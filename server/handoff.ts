import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { z } from 'zod';
import { handoff, handoffText } from '../shared/contracts.ts';

const privateAddress = z.ipv4().refine(ip => {
  const [first, second] = ip.split('.').map(Number);
  return first === 100 && second! >= 64 && second! <= 127;
});
export const route = z.strictObject({ local: privateAddress, peer: privateAddress })
  .refine(r => r.local !== r.peer);
type Route = z.infer<typeof route>;
const ttl = 15 * 60_000;

// 单个待办只存在内存里。接收端只能取正文，不能提交内容，也不需要向中枢传递设备凭据。
export function createOutbox(config: Route, now = Date.now) {
  const { local, peer } = route.parse(config);
  let pending: { id: string; text: string; expires: number } | undefined;
  let timer: NodeJS.Timeout | undefined;
  function clear() {
    clearTimeout(timer);
    pending = undefined;
  }
  function current() {
    if (pending && pending.expires <= now()) clear();
    return pending;
  }
  function apply(raw: z.infer<typeof handoff.input>) {
    const action = handoff.input.parse(raw);
    const item = current();
    if (action.type === 'cancel' && item?.id === action.id) clear();
    if (action.type === 'post' && !item) {
      pending = { id: action.id, text: handoffText.parse(action.text), expires: now() + ttl };
      timer = setTimeout(clear, ttl);
      timer.unref();
    }
    return pending ? { id: pending.id, expires: pending.expires } : null;
  }

  const serve: RequestListener = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Connection', 'close');
    if (req.socket.remoteAddress !== peer || req.headers.host !== local + ':17685'
      || req.headers.origin !== undefined || req.headers['x-sinan-inbox'] !== '1'
      || req.method !== 'GET' || req.url !== '/v1/inbox'
      || req.headers['transfer-encoding'] || req.headers['content-length']) {
      res.writeHead(404).end();
      return;
    }
    const item = current();
    if (!item) { res.writeHead(204).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(item.text);
  };
  return { clear, apply, serve };
}

// 未显式启用时不创建监听。只绑定中枢本机的 Tailscale IPv4，绝不连接对端。
export function startOutbox(enabled: boolean) {
  const local = process.env.SINAN_INBOX_IP;
  const peer = process.env.SINAN_INBOX_PEER;
  if (!enabled || (!local && !peer)) return undefined;
  const config = route.parse({ local, peer });
  const outbox = createOutbox(config);
  const http = createServer({ maxHeaderSize: 4096, headersTimeout: 5000, requestTimeout: 5000 }, outbox.serve);
  http.maxConnections = 8;
  http.setTimeout(5000, socket => socket.destroy());
  const ready = once(http, 'listening').then(() => true, () => false);
  http.on('error', () => console.error('收件箱端口未就绪，请检查私网和端口'));
  http.listen(17685, config.local);
  return {
    async available() { return await ready && http.listening; },
    async run(input: z.infer<typeof handoff.input>) {
      if (!await ready || !http.listening) throw new Error('收件箱未就绪');
      return outbox.apply(input);
    },
    close() { outbox.clear(); http.close(); http.closeAllConnections(); },
  };
}
