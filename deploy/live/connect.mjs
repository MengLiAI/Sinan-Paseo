// 只在已核准的独立实例上登记连接。地址、口令和应用内部错误均不进日志。
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, linkSync, unlinkSync, chownSync, chmodSync, statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { base, config, data, ports, slots, settings } from './paths.mjs';
const load = createRequire(base + '/runtime/package.json');
const { DaemonClient } = load('@getpaseo/client/internal/daemon-client');
const { createPaseoApi } = load('@getpaseo/client');
const secret = slot => readFileSync(config + '/admin/' + slot, 'utf8').trim();
const open = async slot => {
  const c = new DaemonClient({ clientType: 'cli', clientId: randomUUID(),
    url: 'ws://127.0.0.1:' + ports[slot] + '/ws', password: secret(slot),
    reconnect: { enabled: false }, connectTimeoutMs: 7000 });
  await c.connect();
  return c;
};
const output = { timeoutMs: settings.timeoutMs, automaticProjects: [],
  environments: [], mappings: [] };
const run = async () => {
  const hub = await open('hub');
  const api = createPaseoApi(hub);
  try {
    const self = (await hub.listHosts()).self;
    for (const slot of slots) {
      const alias = slot.toUpperCase();
      const directory = data + '/' + slot + '/work';
      const worker = await open(slot);
      let serverId;
      try {
        serverId = (await worker.listHosts()).self.serverId;
        if (!serverId || serverId === self.serverId || output.environments.some(e => e.serverId === serverId)) {
          throw new Error('server');
        }
      } finally { await worker.close(); }
      const label = 'Codex ' + alias;
      let entry = (await hub.listHosts()).hosts.find(h => h.label === label);
      if (!entry) {
        entry = await hub.addHost({ label, connection: 'tcp://127.0.0.1:' + ports[slot]
          + '?password=' + encodeURIComponent(secret(slot)) });
      }
      for (let i = 0; i < 30 && entry?.status !== 'online'; i++) {
        await sleep(500);
        entry = (await hub.listHosts()).hosts.find(h => h.label === label);
      }
      if (entry?.serverId !== serverId || entry.status !== 'online') throw new Error('route');
      const remote = await api.hosts.client(serverId);
      try {
        if ((await remote.hosts.list()).self.serverId !== serverId) throw new Error('mismatch');
        const workspace = await remote.workspaces.open(directory);
        const snapshot = await workspace.refresh();
        if (!snapshot?.id || snapshot.workspaceDirectory !== directory) throw new Error('workspace');
        const bindingId = readFileSync(config + '/' + slot + '/binding', 'utf8').trim();
        output.environments.push({ alias, serverId, enabled: true, bindingId,
          providerModel: 'codex/' + settings.model, capacity: settings.capacity });
        output.mappings.push({ alias, directory, workspaceId: snapshot.id, project: settings.project });
        console.log(alias, '服务编号、路由、工作区已核实');
      } finally { await remote.dispose(); }
    }
    const file = config + '/hub/config.json';
    const temp = file + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(output, null, 2), { mode: 0o640, flag: 'wx' });
    chownSync(temp, 0, statSync(config + '/hub').gid);
    chmodSync(temp, 0o640);
    // 只允许首次登记。后续更新不能自动覆盖原服务和工作区的绑定。
    try { linkSync(temp, file); } finally { unlinkSync(temp); }
  } finally { await api.dispose(); await hub.close(); }
};
try { await run(); } catch (err) {
  const known = ['server','route','mismatch','workspace'];
  console.error('调度连接未就绪', known.includes(err.message) ? err.message : err.name);
  process.exitCode = 1;
}
