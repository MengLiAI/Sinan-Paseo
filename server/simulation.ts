import { createDispatcher } from './dispatcher.ts';
import { paseoConnector, type Hosts } from './paseo.ts';
import type { Config, Observation } from './policy.ts';

export const sample: Config = {
  timeoutMs: 5_000,
  automaticProjects: ['demo'],
  environments: ['A', 'B'].map(alias => ({
    alias, enabled: true, serverId: `simulated-${alias}`, bindingId: `mock-binding-${alias}`,
    capacity: 1, providerModel: 'codex/mock-model',
  })),
  mappings: ['A', 'B'].map(alias => ({
    project: 'demo', alias, workspaceId: `ws-${alias}`, directory: `/simulation/${alias}/repo`,
  })),
};

interface SimulatedAgent {
  id: string;
  workspaceId: string;
  cwd: string;
  labels: Record<string, string>;
  status: 'idle' | 'running';
}

export function simulation(config = sample) {
  const workers = config.environments.map(env => ({
    alias: env.alias,
    serverId: env.serverId,
    observed: { bindingId: env.bindingId, state: 'online', load: 0 } as Observation,
    agents: new Map<string, SimulatedAgent>(),
    disconnectAfterCreate: false,
  }));
  const hosts: Hosts = {
    async client(serverId) {
      const worker = workers.find(item => item.serverId === serverId);
      if (!worker) throw new Error('没有对应的模拟服务');
      return {
        hosts: { list: async () => ({ self: { serverId: worker.serverId } }) },
        workspaces: {
          ref(workspaceId) {
            const mapping = config.mappings.find(m => m.alias === worker.alias && m.workspaceId === workspaceId);
            return {
              refresh: async () => mapping ? { id: workspaceId, workspaceDirectory: mapping.directory } : null,
              agents: {
                async create({ labels }) {
                  if (!mapping || !labels) throw new Error('缺少模拟工作区或标签');
                  // 不同服务的编号刻意从相同的值开始。
                  const id = `mock-agent-${worker.agents.size + 1}`;
                  worker.agents.set(id, { id, workspaceId, cwd: mapping.directory, labels, status: 'idle' });
                  if (worker.disconnectAfterCreate) throw new Error('模拟响应丢失');
                  return { address: { serverId, agentId: id }, workspaceId };
                },
              },
            };
          },
        },
        agents: {
          async list() {
            return {
              entries: [...worker.agents.values()].map(agent => ({ agent })),
              pageInfo: { hasMore: false, nextCursor: null },
            };
          },
          ref: id => ({
            async refresh() {
              const agent = worker.agents.get(id);
              return agent ? { agent } : null;
            },
          }),
        },
        async dispose() {},
      };
    },
  };
  const connect = paseoConnector(hosts, async target => {
    const worker = workers.find(item => item.alias === target.alias);
    if (!worker) throw new Error('模拟环境未登记');
    return worker.observed;
  });
  return { dispatcher: createDispatcher(config, connect), workers, connect };
}
