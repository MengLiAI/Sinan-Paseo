import { spawnSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, chownSync, statSync, chmodSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config, data, slots, base } from './paths.mjs';
import { isRestricted, paused, sameAccount } from './identity.mjs';

export function enrollment(slot, records, current) {
  if (!slots.includes(slot)) return 'invalid';
  if (current?.state === 'pending') return records[slot] ? 'signedOut' : 'pending';
  if (current?.state !== 'verified' || !Array.isArray(current.keys) || !current.keys.length ||
      !current.keys.every(key => /^[a-f0-9]{64}$/.test(key))) return 'denied';
  if (records[slot] && !sameAccount(records[slot], current)) return 'changed';
  for (const [other, record] of Object.entries(records)) {
    if (other !== slot && record.keys.some(key => current.keys.includes(key))) return 'duplicate';
  }
  return records[slot] ? 'existing' : 'new';
}

function inspect(slot) {
  const home = data + '/' + slot;
  const result = spawnSync('/usr/bin/systemd-run', ['--quiet', '--pipe', '--wait', '--collect',
    '--uid=sinan-' + slot, '--gid=sinan-' + slot, '--property=RuntimeMaxSec=23s',
    '--property=ProtectHome=yes', '--property=PrivateTmp=yes', '--property=ProtectSystem=strict',
    '--property=ReadWritePaths=' + home,
    '--property=WorkingDirectory=' + home, '--property=UMask=0077', '--property=NoNewPrivileges=yes',
    '--setenv=HOME=' + home, '--setenv=CODEX_HOME=' + home + '/codex',
    '/usr/bin/node', base + '/tools/identity.mjs', slot, 'enroll'],
    { encoding: 'utf8', timeout: 25000, maxBuffer: 4096 });
  if (result.status !== 0) throw new Error();
  const current = JSON.parse(result.stdout);
  if (current.state === 'restricted') {
    writeFileSync(config + '/paused', 'denied\n', { mode: 0o640 });
    throw new Error();
  }
  return current;
}

async function login(slot, browser) {
  const home = data + '/' + slot;
  const child = spawn('/usr/sbin/runuser', ['-u', 'sinan-' + slot, '--', '/usr/bin/env', '-i',
    'PATH=' + base + '/runtime/node_modules/.bin:/usr/bin:/bin', 'HOME=' + home, 'CODEX_HOME=' + home + '/codex',
    'codex', 'login', ...(browser ? [] : ['--device-auth'])], { cwd: home, stdio: ['ignore', 'pipe', 'pipe'] });
  let denied = false;
  let last = '';
  // 官方链接和设备码仅通过本人的 SSH 连接传递，禁止记录或发给调度服务。
  function display(chunk) {
    last = (last + chunk.toString()).slice(-2048);
    if (isRestricted(last)) denied = true;
    process.stdout.write(chunk);
  }
  child.stdout.on('data', display);
  child.stderr.on('data', display);
  const ok = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve(code === 0));
  });
  if (denied) {
    writeFileSync(config + '/paused', 'denied\n', { mode: 0o640 });
    console.error('收到限制提示，已暂停所有新授权和司南派单。请核查官方提示。');
    return false;
  }
  return ok;
}

async function main(slot, action) {
  if (process.getuid() !== 0 || !slots.includes(slot) || !['check','register','login','browser'].includes(action)) return 2;
  if (paused()) return 3;
  process.umask(0o077);
  const records = {};
  for (const id of slots) {
    const path = config + '/' + id + '/identity.json';
    if (existsSync(path)) records[id] = JSON.parse(readFileSync(path, 'utf8'));
  }
  // register 只登记本人已完成授权的账号，永远不会重新发起登录。
  let current = action === 'check' && !records[slot] ? { state: 'pending' } : inspect(slot);
  if (['login', 'browser'].includes(action) && current.state === 'pending') {
    if (!await login(slot, action === 'browser')) return 4;
    if (paused()) return 3;
    current = inspect(slot);
  }
  if (paused()) return 3;
  const state = enrollment(slot, records, current);
  if (action === 'check' || !['new', 'existing'].includes(state)) {
    const message = { pending: '待登录', signedOut: '原账号已退出，请核对身份后由本人重新登录',
      denied: '订阅或身份无法确认', duplicate: '此账号已绑定其他环境，已停止',
      changed: '与首次绑定的身份不同，已停止', existing: '本机身份匹配', new: '已登录，尚未登记' };
    console.log(slot.toUpperCase(), message[state] ?? '无法核验');
    return ['pending','existing','new'].includes(state) && action === 'check' ? 0 : 5;
  }
  if (state === 'new') {
    const path = config + '/' + slot;
    const bindingId = readFileSync(path + '/binding', 'utf8').trim();
    const record = { keys: current.keys, bindingId };
    const gid = statSync(path).gid;
    if (!Number.isSafeInteger(gid)) throw new Error();
    writeFileSync(path + '/identity.json', JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    chownSync(path + '/identity.json', 0, gid);
    // 只允许本执行用户读取匹配标记，其他执行端和调度用户均不可读。
    chmodSync(path + '/identity.json', 0o640);
  }
  console.log(slot.toUpperCase(), '已登录且身份核验通过，未发送模型任务。');
  return 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try { process.exitCode = await main(process.argv[2], process.argv[3]); }
  catch { console.error('本地身份核验未通过，已停止。'); process.exitCode = 1; }
}
