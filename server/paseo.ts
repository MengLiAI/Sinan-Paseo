import type {
  PaseoProviderActions, PaseoAgent, PaseoAgentHandle, PaseoAgentListOptions, PaseoWorkspace, PaseoWorkspaceAgentCreateOptions,
} from '@getpaseo/client';
import type { Connect } from './dispatcher.ts';
import { refusal, type Observation, type Target } from './policy.ts';

interface Workspace {
  refresh(): Promise<Pick<PaseoWorkspace, 'id' | 'workspaceDirectory'> | null>;
  agents: {
    create(options: PaseoWorkspaceAgentCreateOptions): Promise<Pick<PaseoAgentHandle, 'address' | 'workspaceId'>>;
  };
}

type Snapshot = Pick<PaseoAgent, 'id' | 'workspaceId' | 'cwd' | 'labels' | 'status'> &
  Partial<Pick<PaseoAgent, 'activeTurn' | 'pendingPermissions'>>;
interface Session {
  refresh(): Promise<{agent: Snapshot} | null>;
}

// 只要求使用到的公开接口。真实 PaseoApi 和内存执行端都能实现这一小部分。
export interface Hosts {
  client(serverId: string): Promise<{
    hosts: { list(): Promise<{ self: { serverId: string } }> };
    providers?: Pick<PaseoProviderActions, 'listModels'>;
    workspaces: { ref(id: string): Workspace };
    agents: {
      ref(id: string): Session;
      list(options: PaseoAgentListOptions): Promise<{
        entries: { agent: Snapshot }[];
        pageInfo: { hasMore: boolean; nextCursor: string | null };
      }>;
    };
    dispose(): Promise<void>;
  }>;
}

const requestLabel = 'sinan.request';

export function paseoConnector(
  hosts: Hosts,
  observe: (target: Target) => Promise<Observation>,
  checkExternal = false,
): Connect {
  return async target => {
    const remote = await hosts.client(target.serverId);
    let verified: Workspace | undefined;
    let load = 0;
    function belongs(agent: Snapshot, id: string) {
      return agent.workspaceId === target.workspaceId && agent.cwd === target.directory
        && agent.labels[requestLabel] === id;
    }
    return {
      load: () => load,
      async check(action, reserved) {
        const { self } = await remote.hosts.list();
        if (self.serverId !== target.serverId) return 'server';
        const workspace = remote.workspaces.ref(target.workspaceId);
        const snapshot = await workspace.refresh();
        if (snapshot?.id !== target.workspaceId || snapshot.workspaceDirectory !== target.directory) {
          return 'workspace';
        }
        const observed = await observe(target);
        if (checkExternal && action === 'create' && observed.state === 'online'
          && observed.bindingId === target.bindingId) {
          const active = await remote.agents.list({
            filter: { statuses: ['initializing', 'running'], includeBackground: true },
            page: { limit: 200 },
          });
          if (active.pageInfo.hasMore) return 'busy';
          if (active.entries.some(({ agent }) => agent.cwd === target.directory)) return 'occupied';
          if (target.providerModel.startsWith('codex/')) {
            const catalog = await remote.providers?.listModels('codex', { cwd: target.directory });
            if (catalog?.error) return 'unavailable';
            if (!catalog?.models?.some(m => 'codex/' + m.id === target.providerModel && m.isSelectable !== false)) {
              return 'baseline';
            }
            observed.load += active.entries.filter(({ agent }) => !agent.labels[requestLabel]).length;
          }
        }
        load = observed.load;
        const reason = refusal(target, observed, action, reserved);
        if (!reason && action === 'create') verified = workspace;
        return reason;
      },
      async create({ requestId, prompt, title }) {
        if (!verified) throw new Error('未核验创建目标');
        const agent = await verified.agents.create({
          config: { provider: target.providerModel,
            ...(target.providerModel.startsWith('codex/') ? { modeId: 'auto' } : {}) },
          idempotencyKey: requestId,
          labels: { [requestLabel]: requestId },
          title: title ?? '司南 · ' + target.project + ' · ' + target.alias + ' · ' + requestId.slice(-6),
          prompt,
        });
        const { serverId, agentId } = agent.address;
        return { serverId, agentId, workspaceId: agent.workspaceId ?? '' };
      },
      async matches({ agentId }, requestId) {
        const result = await remote.agents.ref(agentId).refresh();
        const agent = result?.agent;
        return agent?.id === agentId && belongs(agent, requestId);
      },
      async canFinish({ agentId }, requestId) {
        const agent = (await remote.agents.ref(agentId).refresh())?.agent;
        return agent?.id === agentId && belongs(agent, requestId)
          && ['idle', 'closed', 'error'].includes(agent.status)
          && !agent.activeTurn && !Object.keys(agent.pendingPermissions ?? {}).length;
      },
      async find(requestId) {
        const result = await remote.agents.list({
          filter: { labels: { [requestLabel]: requestId }, includeArchived: true },
          page: { limit: 200 },
        });
        const matches = result.entries.filter(({ agent }) => belongs(agent, requestId));
        const [match] = matches;
        if (!match || matches.length !== 1 || result.pageInfo.hasMore) return null;
        return { serverId: target.serverId, workspaceId: target.workspaceId, agentId: match.agent.id };
      },
      dispose: () => remote.dispose(),
    };
  };
}
