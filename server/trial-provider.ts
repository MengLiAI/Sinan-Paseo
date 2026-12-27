import { randomUUID } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import type { ProviderEvent, ProviderRegistration } from '@getpaseo/plugin/server/provider';
import { trialHistory, type Turn } from './trial-history.ts';

// 只在独立试用实例注册。输入留在该实例的原生 Paseo 会话中，不执行命令或调用模型。
export const trialProvider: ProviderRegistration = {
  id: 'sinan-trial', label: '司南模拟执行端',
  async status() { return { available: true }; },
  async connect() {
    const home = process.env.PASEO_HOME;
    if (process.env.SINAN_MODE !== 'trial' || !home || !isAbsolute(home)) throw new Error('需要隔离试用环境');
    const history = trialHistory(join(home, 'sinan-echo.sqlite'));
    const sessions = new Map<string, { cwd: string; id: string }>();
    const listeners = new Set<(event: ProviderEvent) => void>();
    const capabilities = ['prompt.message', 'session.persistence'];
    const emit = (event: ProviderEvent) => listeners.forEach(listener => listener(event));
    function publish(sessionId: string, turn: Turn) {
      for (const item of turn.items) emit({ type: 'timeline.item', sessionId, item, timestamp: turn.timestamp });
    }
    return {
      version: 1,
      capabilities,
      onEvent(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      async close() { listeners.clear(); sessions.clear(); history.close(); },
      async send(input) {
        if (input.type === 'catalog') {
          emit({ type: 'catalog', requestId: input.requestId, catalog: {
            models: [{ id: 'echo', label: '模拟回执', isDefault: true }], defaultModel: 'echo', modes: [],
          } });
        } else if (input.type === 'session.open') {
          const { requestId, sessionId, config } = input;
          const id = input.persistence ? input.persistence.data : randomUUID();
          if (typeof id !== 'string' || !id) throw new Error('模拟会话标识无效');
          sessions.set(sessionId, { cwd: config.cwd, id });
          emit({ type: 'session.opened', requestId, sessionId, capabilities, restoration: 'core',
            cwd: config.cwd, persistence: { version: 1, data: id } });
          if (input.history === 'replay') {
            for (const turn of history.read(config.cwd, id)) publish(sessionId, turn);
          }
          emit({ type: 'session.ready', sessionId, requestId });
        } else if (input.type === 'session.prompt') {
          const { sessionId, prompt } = input;
          const session = sessions.get(sessionId);
          if (!session) throw new Error('模拟会话尚未就绪');
          const { clientMessageId } = prompt;
          const text = prompt.input.type === 'message'
            ? prompt.input.content.filter(c => c.type === 'text').map(c => c.text).join('\n') : '';
          const turn = history.append(session.cwd, session.id, clientMessageId, text);
          if (!turn) {
            emit({ type: 'session.prompt_result', sessionId, clientMessageId, result: { type: 'completed' } });
            return;
          }
          const turnId = randomUUID();
          emit({ type: 'session.prompt_result', sessionId, clientMessageId, result: { type: 'turn', turnId } });
          emit({ type: 'session.turn', sessionId, turnId, state: 'started' });
          publish(sessionId, turn);
          emit({ type: 'session.turn', sessionId, turnId, state: 'completed' });
        } else if ('requestId' in input) {
          if (input.type === 'session.close') sessions.delete(input.sessionId);
          emit({ type: 'request.completed', requestId: input.requestId });
        }
      },
    };
  },
};
