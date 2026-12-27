import { get } from 'node:http';
import { address } from '../shared/contracts.ts';

// 不使用浏览器或系统代理。不跟随重定向，不发送文件、Cookie、Paseo 身份或请求体。
export function pull(ip: string, request = get): Promise<string | null> {
  const hostname = address.parse(ip);
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('收件箱不可用'));
    const req = request({ hostname, port: 17685, path: '/v1/inbox', family: 4, agent: false,
      headers: { 'X-Sinan-Inbox': '1' }, maxHeaderSize: 4096 }, res => {
      res.once('error', fail);
      if (res.statusCode === 204) { res.destroy(); resolve(null); return; }
      if (res.statusCode !== 200 || res.headers['content-type'] !== 'text/plain; charset=utf-8'
        || res.headers['content-encoding']) { res.destroy(); fail(); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 16000) { res.destroy(); fail(); } else chunks.push(chunk);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8').replaceAll('\r\n', '\n');
        if (!res.complete || !text.trim() || text.length > 4000 ||
          /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(text)) {
          fail(); return;
        }
        resolve(text);
      });
    });
    const timer = setTimeout(() => { req.destroy(); fail(); }, 6000);
    req.once('error', fail);
    req.once('close', () => clearTimeout(timer));
  });
}
