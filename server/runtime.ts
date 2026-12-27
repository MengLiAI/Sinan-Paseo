import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { PaseoApi } from '@getpaseo/client';
import { createDispatcher } from './dispatcher.ts';
import { paseoConnector } from './paseo.ts';
import { type Config, readTargets } from './policy.ts';
import { sample, simulation } from './simulation.ts';
import { taskStore } from './store.ts';
import { trialProvider } from './trial-provider.ts';
import { loadConfig, verifySlot } from './live.ts';

async function trialConfig(root: string, api: PaseoApi): Promise<Config> {
  const { self } = await api.hosts.list();
  const config = structuredClone(sample);
  for (const env of config.environments) {
    env.serverId = self.serverId;
    env.providerModel = trialProvider.id + '/echo';
  }
  for (const mapping of config.mappings) {
    mapping.directory = join(root, 'workspaces', mapping.alias);
    mkdirSync(mapping.directory, { recursive: true, mode: 0o700 });
    mapping.workspaceId = (await api.workspaces.open(mapping.directory)).id;
  }
  return config;
}

export function createRuntime() {
  const root = process.env.SINAN_HOME;
  const kind = z.enum(['offline', 'trial', 'connected']).parse(process.env.SINAN_MODE ?? 'offline');
  const info = { kind, persistent: kind !== 'offline' };
  let current: Promise<ReturnType<typeof createDispatcher>> | undefined;

  async function start(api: PaseoApi) {
    if (!root || !isAbsolute(root)) throw new Error('请设置独立的 SINAN_HOME 绝对路径');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    if ((statSync(root).mode & 0o077) !== 0) throw new Error('调度状态目录必须为私有目录');
    const config: Config = kind === 'trial' ? await trialConfig(root, api)
      : loadConfig(process.env.SINAN_CONFIG);
    const { targets } = readTargets(config);
    if (kind === 'connected') {
      const { self } = await api.hosts.list();
      if (targets.some(t => t.serverId === self.serverId || !t.providerModel.startsWith('codex/'))) {
        throw new Error('执行端必须为单独登记的 Codex 实例');
      }
    }
    const connect = paseoConnector(api.hosts, async target => kind === 'trial'
      ? { state: 'online', bindingId: target.bindingId, load: 0 }
      : verifySlot(target, process.env.SINAN_SOCKET_DIR ?? '', config.timeoutMs), true);
    return createDispatcher(config, connect, taskStore(join(root, kind + '.sqlite')));
  }
  return {
    info,
    async environments(context: { paseo: PaseoApi }) {
      const dispatcher = await this.get(context);
      if (kind !== 'connected') return dispatcher.listEnvironments();
      return dispatcher.describeAccounts();
    },
    get(context: { paseo: PaseoApi }) {
      if (!current) {
        current = (kind === 'offline' ? Promise.resolve(simulation().dispatcher) : start(context.paseo))
          .catch(() => {
            current = undefined;
            throw new Error('司南初始化失败，请核对运行目录、项目映射与执行端权限');
          });
      }
      return current;
    },
    async close() { (await current)?.close(); },
  };
}
