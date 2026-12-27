import type { PluginServerContext } from '@getpaseo/plugin/server';
import { startOutbox } from './server/handoff.ts';
import { handoff, finish, listEnvironments, listTasks, locate, recommend, recover, runtime, submit } from './shared/contracts.ts';
import { createRuntime } from './server/runtime.ts';
import { trialProvider } from './server/trial-provider.ts';

export default function contribute(server: PluginServerContext) {
  const service = createRuntime();
  if (service.info.kind === 'trial') server.registerProvider(trialProvider);
  const outbox = startOutbox(service.info.kind === 'connected');
  if (outbox) server.handle(handoff, input => outbox.run(input));
  server.handle(runtime, async () => await outbox?.available() ? { ...service.info, inbox: true } : service.info);
  server.handle(listEnvironments, (_, ctx) => service.environments(ctx));
  server.handle(listTasks, async (_, ctx) => (await service.get(ctx)).listTasks());
  server.handle(submit, async (input, ctx) => (await service.get(ctx)).dispatch(input));
  server.handle(recommend, async ({ project }, ctx) => (await service.get(ctx)).recommend(project));
  server.handle(locate, async ({ requestId }, ctx) => (await service.get(ctx)).locate(requestId));
  server.handle(recover, async ({ requestId }, ctx) => (await service.get(ctx)).recover(requestId));
  server.handle(finish, async ({ requestId }, ctx) => (await service.get(ctx)).finish(requestId));
  return async () => { outbox?.close(); await service.close(); };
}
