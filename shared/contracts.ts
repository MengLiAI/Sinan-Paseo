import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const name = z.string().trim().min(1);
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,96}$/);
export const selection = z.strictObject({ project: name, alias: name });
const mode = z.enum(['manual', 'recommend', 'auto']);
const title = name.max(80).optional();
const submission = z.strictObject({
  project: name, alias: name.optional(), requestId, title, mode: mode.optional(),
  prompt: z.string().max(32000).refine(text => text.trim().length > 0),
}).refine(r => r.mode === 'auto' ? !r.alias : !!r.alias);

export const messages = {
  unmapped: '项目没有映射到指定环境',
  disabled: '指定环境已停用',
  offline: '等待原环境上线',
  busy: '等待指定环境空闲',
  occupied: '写入目标已占用，确认原任务结束后再试',
  denied: '授权被拒，已暂停',
  limited: '使用受限，已暂停',
  notEnrolled: '请先在 Mac 上为此环境完成官方授权',
  identity: '请先核验原账号身份',
  server: '服务编号与登记不符',
  workspace: '工作区不存在或目录与登记不符',
  baseline: '项目版本、工具或模型尚未核验',
  changed: '原环境绑定发生变化，请核对原配置',
  session: '原会话不存在或归属不符',
  conflict: '请求编号已用于其他项目或环境',
  missing: '找不到请求记录',
  checking: '正在创建，请查询原请求',
  uncertain: '创建结果待核实，请核对原环境，勿重复派发',
  unresolved: '此工作区有待核实的创建，请先核对原请求',
  timeout: '核验超时，已停止本次操作',
  unavailable: '无法核验目标，已停止本次操作',
  autoDisabled: '项目尚未开放自动派单',
  confirm: '推荐结果已变化，请重新查看并确认',
  running: '会话仍在运行或等待审批，暂不能结束',
  ambiguous: '未找到唯一匹配的原会话，保留待核实',
} as const;
export type Reason = keyof typeof messages;
const reason = z.enum(Object.keys(messages) as Reason[]);
const address = z.strictObject({ serverId: name, workspaceId: name, agentId: name });
const metadata = selection.extend({
  requestId, mode, title, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  decision: z.string().optional(),
});
export const task = z.discriminatedUnion('status', [
  metadata.extend({ status: z.enum(['created', 'completed']), address }),
  metadata.extend({ status: z.literal('creating'), reason: z.literal('checking') }),
  metadata.extend({ status: z.literal('uncertain'), reason: z.literal('uncertain') }),
  metadata.extend({ status: z.enum(['waiting', 'blocked', 'failed']), reason }),
]);
const lookup = z.strictObject({ requestId });
const unavailable = z.strictObject({ status: z.literal('unavailable'), reason });
export const listEnvironments = defineRpc({
  name: 'environments.list', input: z.strictObject({}),
  output: z.array(selection.extend({ enabled: z.boolean(), automatic: z.boolean(),
    account: z.enum(['verified', 'pending', 'blocked']).optional() })),
});
export const runtime = defineRpc({
  name: 'runtime.info', input: z.strictObject({}),
  output: z.strictObject({ kind: z.enum(['offline', 'trial', 'connected']), persistent: z.boolean(), inbox: z.boolean().optional() }),
});
export const submit = defineRpc({ name: 'tasks.submit', input: submission, output: task });
export const listTasks = defineRpc({ name: 'tasks.list', input: z.strictObject({}), output: z.array(task) });
export const locate = defineRpc({
  name: 'tasks.locate', input: lookup,
  output: z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('ready'), alias: name, address }), unavailable,
  ]),
});
export const recommend = defineRpc({
  name: 'tasks.recommend', input: z.strictObject({ project: name }),
  output: z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('suggested'), alias: name, explanation: name }), unavailable,
  ]),
});
const update = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('updated'), task }), unavailable,
]);
export const recover = defineRpc({ name: 'tasks.recover', input: lookup, output: update });
export const finish = defineRpc({ name: 'tasks.finish', input: lookup, output: update });

export type Submission = z.infer<typeof submission>;
export type Task = z.infer<typeof task>;
export type Address = z.infer<typeof address>;
export type Location = z.infer<typeof locate.output>;
export type Recommendation = z.infer<typeof recommend.output>;
export type Update = z.infer<typeof update>;

// 与派单完全分离。中枢只提供待办文本，不接收主机地址、文件路径或执行参数。
export const handoffText = z.string().trim().min(1).max(4000)
  .refine(t => !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(t.replaceAll('\r\n', '\n')));
export const handoff = defineRpc({
  name: 'handoff.manage',
  input: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('status') }),
    z.strictObject({ type: z.literal('post'), id: requestId, text: handoffText }),
    z.strictObject({ type: z.literal('cancel'), id: requestId }),
  ]),
  output: z.strictObject({ id: requestId, expires: z.number().int().positive() }).nullable(),
});
