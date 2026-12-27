import { connect } from 'node:net';
import { isAbsolute, join } from 'node:path';
import { lstatSync, readFileSync } from 'node:fs';
import { type Config, type Observation, type Target } from './policy.ts';

export function loadConfig(path: string | undefined): Config {
  if (!path || !isAbsolute(path)) throw new Error('缺少真实环境配置');
  const info = lstatSync(path);
  if (!info.isFile() || info.uid !== 0 || (info.mode & 0o022)) throw new Error('环境配置必须由管理员维护');
  return JSON.parse(readFileSync(path, 'utf8'));
}

// 每次派单和导航都向执行用户核验。只接受固定绑定的本地应答，不将身份字段传给页面。
export async function verifySlot(target: Target, directory: string, timeoutMs: number): Promise<Observation> {
  const unknown: Observation = { state: 'online', bindingId: null, load: 0 };
  if (!/^[A-Z][A-Z0-9]{0,15}$/.test(target.alias) || !isAbsolute(directory)) return unknown;
  const path = join(directory, 'sinan-verify-' + target.alias.toLowerCase() + '.sock');
  try {
    const meta = lstatSync(path);
    if (!meta.isSocket() || meta.uid !== process.getuid?.() || (meta.mode & 0o077)) return unknown;
    const data = await new Promise<string>((resolve, reject) => {
      const socket = connect(path);
      let result = '';
      const timer = setTimeout(() => socket.destroy(new Error('验证超时')), timeoutMs);
      socket.setEncoding('utf8');
      socket.on('data', part => {
        result += part;
        if (result.length > 128) socket.destroy(new Error('无效响应'));
      });
      socket.once('error', reject);
      socket.once('end', () => resolve(result));
      socket.once('close', () => clearTimeout(timer));
    });
    if (data === 'pending\n') return { ...unknown, state: 'pending' };
    if (data === 'denied\n') return { ...unknown, state: 'denied' };
    if (data !== target.bindingId + '\n' || !/^[a-f\d-]{36}$/.test(target.bindingId)) return unknown;
    return { ...unknown, bindingId: target.bindingId };
  } catch {
    return unknown;
  }
}
