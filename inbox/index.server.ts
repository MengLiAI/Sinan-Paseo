import type { PluginServerContext } from '@getpaseo/plugin/server';
import { config, receive } from './shared/contracts.ts';
import { pull } from './server/pull.ts';

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(config);
  server.handle(receive, async () => {
    const current = await settings.read();
    if (current.status !== 'ready' || !current.values.ip) throw new Error('请先设置中枢地址');
    return { text: await pull(current.values.ip) };
  });
  // Paseo 在卸载时清理本插件的注册项，取件只创建有时限的单次请求。
  return async () => {};
}
