import {
  submit, type Address, type Location, type Reason, type Recommendation, type Submission,
  type Task, type Update,
} from '../shared/contracts.ts';
import { readTargets, type Config, type Target } from './policy.ts';
import { binding, lockKeys, taskStore, type Entry } from './store.ts';

export interface TargetClient {
  check(action: 'create' | 'locate', reserved: number): Promise<Reason | null>;
  create(input: Submission): Promise<Address>;
  matches(address: Address, requestId: string): Promise<boolean>;
  canFinish?(address: Address, requestId: string): Promise<boolean>;
  find?(requestId: string): Promise<Address | null>;
  load?(): number;
  dispose(): Promise<void>;
}
export type Connect = (target: Target) => Promise<TargetClient>;

function stopped(reason: Reason) {
  if (reason === 'uncertain') return { status: 'uncertain', reason } as const;
  if (['busy', 'offline', 'occupied'].includes(reason)) return { status: 'waiting', reason } as const;
  if (reason === 'unavailable' || reason === 'timeout') return { status: 'failed', reason } as const;
  return { status: 'blocked', reason } as const;
}
const unavailable = (reason: Reason) => ({ status: 'unavailable', reason } as const);

async function release(client: TargetClient) {
  try {
    await client.dispose();
  } catch {
    console.warn('司南未能释放目标客户端，请检查连接状态');
  }
}

function reservation(target: Target, entries: Entry[]): number | Reason {
  let reserved = 0;
  const keys = lockKeys(target);
  for (const entry of entries) {
    const status = entry.task.status;
    if (!['creating', 'created', 'uncertain'].includes(status)) continue;
    if (entry.locks.some(key => keys.includes(key))) {
      if (status === 'uncertain') return 'unresolved';
      return status === 'creating' ? 'busy' : 'occupied';
    }
    if (entry.serverId === target.serverId && entry.task.alias === target.alias) reserved++;
  }
  return reserved >= target.capacity ? 'busy' : reserved;
}

export function createDispatcher(config: Config, connect: Connect, store = taskStore()) {
  const { targets, timeoutMs, automatic } = readTargets(config);
  function resolve(project: string, alias?: string) {
    return targets.find(t => t.project === project && t.alias === alias);
  }

  async function withTarget<T>(
    target: Target, action: 'create' | 'locate' | 'preview',
    work: (client: TargetClient) => Promise<T | Reason>, reserved = 0,
  ): Promise<T | Reason> {
    if (!target.enabled) return 'disabled';
    let expired = false;
    let sent = false;
    let active: TargetClient | undefined;
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<Reason>(resolve => {
      timer = setTimeout(() => {
        expired = true;
        resolve(sent ? 'uncertain' : 'timeout');
      }, timeoutMs);
    });
    async function run(): Promise<T | Reason> {
      const client = await connect(target);
      if (expired) {
        await release(client);
        return 'timeout';
      }
      active = client;
      const reason = await client.check(action === 'preview' ? 'create' : action, reserved);
      if (reason) return reason;
      if (expired) return 'timeout';
      sent = action === 'create';
      return work(client);
    }
    try {
      return await Promise.race([run(), deadline]);
    } catch {
      return sent ? 'uncertain' : 'unavailable';
    } finally {
      clearTimeout(timer);
      if (active) void release(active);
    }
  }

  async function recommend(project: string): Promise<Recommendation> {
    const options = targets.filter(t => t.project === project && t.enabled);
    if (!options.length) return unavailable('unmapped');
    const candidates: { target: Target; load: number }[] = [];
    let refusal: Reason | undefined;
    for (const target of options) {
      const count = reservation(target, store.entries());
      const load = typeof count === 'string' ? count : await withTarget<number>(
        target, 'preview', async client => count + (client.load?.() ?? 0), count);
      if (typeof load === 'string') {
        // 身份或使用限制、授权异常不得触发换号。
        if (['limited', 'denied', 'identity', 'server', 'unresolved', 'unavailable'].includes(load)) return unavailable(load);
        refusal ??= load;
      } else {
        candidates.push({ target, load });
      }
    }
    candidates.sort((a, b) => (a.target.priority ?? 0) - (b.target.priority ?? 0) || a.load - b.load);
    const choice = candidates[0];
    if (!choice) return unavailable(refusal ?? 'unavailable');
    const { target, load } = choice;
    const explanation = '项目和身份已核验 · 当前占用 ' + load + '/' + target.capacity
      + (candidates.length > 1 ? ' · 按项目偏好、负载及登记顺序选择' : ' · 唯一可用环境');
    return { status: 'suggested', alias: target.alias, explanation };
  }

  async function dispatch(input: Submission): Promise<Task> {
    const request = submit.input.parse(input);
    const { requestId, project, mode = 'manual' } = request;
    const now = new Date().toISOString();
    const meta = {
      requestId, project, ...(request.title ? { title: request.title } : {}), alias: request.alias ?? '待分配', mode, createdAt: now, updatedAt: now,
    };
    function replay(existing: Task): Task {
      if (existing.project !== project || existing.mode !== mode
        || (request.alias && existing.alias !== request.alias)) {
        return { ...meta, status: 'blocked', reason: 'conflict' };
      }
      return existing;
    }
    const existing = store.get(requestId);
    if (existing) return replay(existing.task);

    let decision = '手动指定';
    let reason: Reason | undefined;
    if (mode !== 'manual') {
      const advice = mode === 'auto' && !automatic.has(project)
        ? unavailable('autoDisabled') : await recommend(project);
      if (advice.status === 'unavailable') reason = advice.reason;
      else if (mode === 'recommend' && advice.alias !== request.alias) reason = 'confirm';
      else {
        meta.alias = advice.alias;
        decision = advice.explanation;
      }
    }
    // 推荐和提交间可能有另一台设备抢先操作，锁内重新核对编号和占用。
    const plan = store.transaction(() => {
      const prior = store.get(requestId);
      if (prior) return replay(prior.task);
      const target = resolve(project, meta.alias);
      if (reason || !target) return store.save({ ...meta, ...stopped(reason ?? 'unmapped') });
      const count = reservation(target, store.entries());
      if (typeof count === 'string') return store.save({ ...meta, ...stopped(count) });
      store.save({ ...meta, decision, status: 'creating', reason: 'checking' }, target);
      return { target, count };
    });
    if ('status' in plan) return plan;
    const { target, count } = plan;
    const result = await withTarget<Address>(target, 'create', async client => {
      const { serverId, workspaceId, agentId } = await client.create(request);
      if (serverId !== target.serverId || workspaceId !== target.workspaceId || !agentId?.trim()) {
        return 'uncertain';
      }
      return { serverId, workspaceId, agentId };
    }, count);
    const outcome = typeof result === 'string' ? stopped(result) : { status: 'created' as const, address: result };
    return store.save({ ...meta, decision, updatedAt: new Date().toISOString(), ...outcome }, target);
  }

  function original(entry: Entry) {
    const target = resolve(entry.task.project, entry.task.alias);
    return target && binding(target) === entry.binding ? target : undefined;
  }

  async function locate(requestId: string): Promise<Location> {
    const entry = store.get(requestId);
    if (!entry) return unavailable('missing');
    const { task } = entry;
    if (!('address' in task)) return unavailable(task.reason);
    const target = original(entry);
    if (!target) return unavailable('changed');
    const result = await withTarget<Address>(target, 'locate', async client =>
      await client.matches(task.address, requestId) ? task.address : 'session');
    return typeof result === 'string' ? unavailable(result)
      : { status: 'ready', alias: task.alias, address: result };
  }

  async function update(requestId: string, action: 'recover' | 'finish'): Promise<Update> {
    const entry = store.get(requestId);
    if (!entry) return unavailable('missing');
    const { task } = entry;
    if (task.status !== (action === 'recover' ? 'uncertain' : 'created')) return unavailable('conflict');
    const target = original(entry);
    if (!target) return unavailable('changed');
    const result = await withTarget<Address>(target, 'locate', async client => {
      if ('address' in task) {
        return await client.canFinish?.(task.address, requestId) ? task.address : 'running';
      }
      const found = await client.find?.(requestId);
      return found && found.serverId === target.serverId && found.workspaceId === target.workspaceId
        && await client.matches(found, requestId) ? found : 'ambiguous';
    });
    if (typeof result === 'string') return unavailable(result);
    return store.transaction(() => {
      if (store.get(requestId)?.task.status !== task.status) return unavailable('conflict');
      const { alias, project, mode, createdAt, decision } = task;
      return {
        status: 'updated' as const,
        task: store.save({
          requestId, alias, project, mode, createdAt, decision, title: task.title, updatedAt: new Date().toISOString(),
          status: action === 'recover' ? 'created' : 'completed', address: result,
        }, target),
      };
    });
  }

  return {
    describeAccounts: async () => Promise.all(targets.map(async target => {
      const check = await withTarget<boolean>(target, 'locate', async () => true);
      const account = check === true ? 'verified' as const : check === 'notEnrolled' ? 'pending' as const : 'blocked' as const;
      return { alias: target.alias, project: target.project, account, enabled: account === 'verified',
        automatic: automatic.has(target.project) };
    })),
    listEnvironments: () => targets.map(({ project, alias, enabled }) =>
      ({ project, alias, enabled, automatic: automatic.has(project) })),
    listTasks: () => store.entries().map(entry => entry.task),
    dispatch, locate, recommend,
    recover: (id: string) => update(id, 'recover'),
    finish: (id: string) => update(id, 'finish'),
    close: store.close,
  };
}
