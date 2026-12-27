import { z } from 'zod';
import { name, selection, type Reason } from '../shared/contracts.ts';

const environment = z.strictObject({
  alias: name,
  enabled: z.boolean(),
  serverId: name,
  bindingId: name,
  capacity: z.int().positive(),
  providerModel: z.string().regex(/^(codex|sinan-trial)\/[^\s/]+$/),
});
const mapping = selection.extend({
  workspaceId: name,
  directory: name.startsWith('/'),
  priority: z.int().nonnegative().optional(),
  writeTarget: name.optional(),
  revision: name.optional(),
});
const configuration = z.strictObject({
  automaticProjects: z.array(name).optional(),
  timeoutMs: z.int().positive().max(2_147_483_647),
  environments: z.array(environment).min(1),
  mappings: z.array(mapping).min(1),
});
export type Config = z.infer<typeof configuration>;
export type Target = Readonly<z.infer<typeof environment> & z.infer<typeof mapping>>;
export interface Observation {
  bindingId: string | null;
  state: 'online' | 'offline' | 'denied' | 'limited' | 'pending';
  load: number;
  revision?: string;
  ready?: boolean;
}

export function readTargets(input: Config) {
  const { timeoutMs, environments, mappings, automaticProjects } = configuration.parse(input);
  const trial = environments.every(env => env.providerModel === 'sinan-trial/echo');
  for (const key of ['alias', 'serverId', 'bindingId'] as const) {
    if (trial && key === 'serverId') continue;
    if (new Set(environments.map(env => env[key])).size !== environments.length) {
      throw new Error(`执行环境的 ${key} 重复`);
    }
  }
  const targets: Target[] = [];
  for (const mapping of mappings) {
    const env = environments.find(item => item.alias === mapping.alias);
    if (!env) throw new Error('项目引用了未登记的执行环境');
    if (targets.some(t => t.project === mapping.project && t.alias === mapping.alias)) {
      throw new Error('同一项目和环境只能映射到一个工作区');
    }
    targets.push(Object.freeze({ ...env, ...mapping }));
  }
  const automatic = new Set(automaticProjects);
  for (const project of automatic) {
    if (!targets.some(t => t.project === project)) throw new Error('自动派单项目未登记');
  }
  return { targets, timeoutMs, automatic };
}

// 忙碌时仍可查看旧会话。身份和授权要求对两种操作都生效。
export function refusal(
  target: Target, observed: Observation, action: 'create' | 'locate', reserved = 0,
): Reason | null {
  if (!target.enabled) return 'disabled';
  if (observed.state === 'pending') return 'notEnrolled';
  if (observed.state === 'offline' || observed.state === 'denied' || observed.state === 'limited') {
    return observed.state;
  }
  if (observed.state !== 'online') return 'unavailable';
  if (observed.bindingId !== target.bindingId) return 'identity';
  if (action === 'create') {
    if (observed.ready === false || (target.revision && observed.revision !== target.revision)) return 'baseline';
    if (!Number.isSafeInteger(observed.load) || observed.load < 0) return 'unavailable';
    if (observed.load + reserved >= target.capacity) return 'busy';
  }
  return null;
}
