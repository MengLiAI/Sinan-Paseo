// 每个执行用户只通过 Codex 的本地 app-server 核验自己的身份。
// 官方 CLI 每次启动时都需要发现工作区路由。司南不读取登录文件、不发起模型任务。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { createServer } from 'node:net';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config, slots } from './paths.mjs';

const restrictedFile = slot => '/var/lib/sinan-live/guard-' + slot + '/paused';
export function paused() {
  return existsSync(config + '/paused') || slots.some(slot => existsSync(restrictedFile(slot)));
}

export function accountInfo(result) {
  if (result?.account === null) return { state: 'pending' };
  if (result?.account?.type !== 'chatgpt') return { state: 'denied' };
  const { userId, account: { email, planType } } = result;
  const keys = [];
  if (typeof userId === 'string' && userId.trim()) keys.push('id:' + userId.trim());
  if (typeof email === 'string' && email.includes('@')) keys.push('email:' + email.trim().toLowerCase());
  if (!keys.length || typeof planType !== 'string' || !planType.trim() ||
      ['unknown', 'free'].includes(planType.trim().toLowerCase())) return { state: 'denied' };
  return { state: 'verified', keys: keys.map(key => createHash('sha256').update(key).digest('hex')) };
}

export function isRestricted(message) {
  return /\b403\b|device limit reached|subscription_sharing_user_not_eligible/i.test(message);
}

export async function inspect() {
  const child = spawn('/opt/sinan-live/runtime/node_modules/.bin/codex',
    ['app-server', '--listen', 'stdio://', '--forced-login-method', 'chatgpt'],
    { stdio: ['pipe', 'pipe', 'pipe'], cwd: process.env.HOME });
  let restricted = false;
  child.stderr.on('data', chunk => {
    if (isRestricted(chunk.toString())) {
      restricted = true;
      child.kill();
    }
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 19000);
  const send = (method, id, params) => child.stdin.write(JSON.stringify({ method, id, params }) + '\n');
  child.stdin.on('error', () => child.kill());
  child.on('error', () => child.stdout.destroy());
  try {
    send('initialize', 0, { clientInfo: { name: 'sinan', title: 'Sinan', version: '0.4.0' } });
    for await (const line of createInterface({ input: child.stdout })) {
      const response = JSON.parse(line);
      if (response.id === undefined) continue;
      if (restricted || isRestricted(JSON.stringify(response.error ?? {}))) return { state: 'restricted' };
      if (response.error) break;
      if (response.id === 0) {
        send('initialized', undefined, {});
        send('account/read', 1, { refreshToken: false });
      } else if (response.id === 1) {
        return accountInfo(response.result);
      }
    }
    if (restricted) return { state: 'restricted' };
    throw new Error('无法核查 Codex 身份');
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    child.kill();
  }
}

export function sameAccount(record, current) {
  return current?.state === 'verified' && record.keys.length > 0
    && record.keys.every(key => current.keys.includes(key));
}

async function check(slot) {
  const path = config + '/' + slot + '/identity.json';
  if (paused()) return 'denied';
  if (!existsSync(path)) return 'pending';
  const record = JSON.parse(readFileSync(path, 'utf8'));
  const current = await inspect();
  if (current.state === 'restricted') writeFileSync(restrictedFile(slot), 'denied\n', { mode: 0o600 });
  if (paused() || !sameAccount(record, current)) return 'denied';
  return record.bindingId;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [slot, mode] = process.argv.slice(2);
  if (!slots.includes(slot) || process.env.HOME !== '/var/lib/sinan-live/' + slot || process.getuid() === 0) {
    process.exit(2);
  }
  if (mode === 'enroll') {
    // 只交给本机登记进程的匿名管道。禁止输出到交互终端。
    if (process.stdout.isTTY) process.exit(2);
    process.stdout.write(JSON.stringify(await inspect()));
  } else {
    let checking;
    createServer(socket => {
      socket.on('error', () => socket.destroy());
      checking ??= check(slot).catch(() => 'error').finally(() => { checking = undefined; });
      void checking.then(result => socket.end(result + '\n'));
    }).listen({ fd: 3 });
  }
}
