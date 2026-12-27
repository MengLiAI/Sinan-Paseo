// 只检查调度 RPC、相连服务和账号核验状态。绝不创建会话或查询任务正文。
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { base, config, ports, settings, slots } from './paths.mjs';
import { paused } from './identity.mjs';

const { DaemonClient } = createRequire(base + '/runtime/package.json')('@getpaseo/client/internal/daemon-client');
const c = new DaemonClient({ clientType: 'cli', clientId: randomUUID(),
  url: 'ws://127.0.0.1:' + ports.hub + '/ws',
  password: readFileSync(config + '/admin/hub', 'utf8').trim(),
  reconnect: { enabled: false }, connectTimeoutMs: 7000 });
let step = '调度服务鉴权';
try {
  if (paused()) throw new Error('暂停');
  await c.connect();
  step = '插件加载';
  for (let i = 0; i < 40; i++) {
    const plugin = (await c.listPlugins()).find(p => p.id === 'sinan');
    if (plugin?.status === 'running') break;
    if (plugin?.status === 'failed' || i === 39) throw new Error();
    await sleep(500);
  }
  const rpc = method => c.invokePluginRpc('sinan', method, {});
  step = '运行模式';
  const info = await rpc('runtime.info');
  if (info.kind !== 'connected' || !info.persistent) throw new Error();
  const inbox = config + '/hub/inbox.env';
  const enabled = existsSync(inbox) && readFileSync(inbox, 'utf8').includes('SINAN_INBOX_PEER=');
  if (Boolean(info.inbox) !== enabled) { step = '收件箱监听'; throw new Error(); }
  if (process.argv[2] !== '--ready') {
    step = '服务路由';
    const { environments } = JSON.parse(readFileSync(config + '/hub/config.json', 'utf8'));
    let { hosts, self } = await c.listHosts();
    for (let i = 0; i < 20 && !environments.every(e =>
      hosts.some(h => h.serverId === e.serverId && h.status === 'online')); i++) {
      await sleep(500);
      hosts = (await c.listHosts()).hosts;
    }
    if (new Set([self, ...environments].map(e => e.serverId)).size !== slots.length + 1 ||
      !environments.every(e => hosts.some(h => h.serverId === e.serverId && h.status === 'online'))) throw new Error();
    step = '账号核验';
    const items = await rpc('environments.list');
    if (items.length !== slots.length) throw new Error();
    for (const slot of slots) {
      const alias = slot.toUpperCase();
      const row = items.find(e => e.alias === alias && e.project === settings.project);
      const enrolled = existsSync(config + '/' + slot + '/identity.json');
      if (row?.account !== (enrolled ? 'verified' : 'pending') || row.enabled !== enrolled || row.automatic) {
        step = alias + ' 的路由、工作区或身份状态';
        throw new Error();
      }
      console.log(alias, enrolled ? '已核验' : '待登录');
    }
  }
  console.log('司南真实调度插件已就绪');
} catch {
  console.error('检查未通过，请核查' + step);
  process.exitCode = 1;
} finally { await c.close(); }
