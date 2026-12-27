import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const base = '/opt/sinan-live';
export const config = '/etc/sinan-live';
export const data = '/var/lib/sinan-live';
export const inboxPort = 17685;
const read = file => JSON.parse(readFileSync(file, 'utf8'));

export function validate(value) {
  const { port, slots, capacity, model, project, timeoutMs } = value;
  if (!slots || typeof slots !== 'object' || Array.isArray(slots) || !Object.keys(slots).length ||
      !Object.keys(slots).every(key => /^[a-z][a-z0-9]{0,15}$/.test(key) &&
        !['hub', 'live', 'admin', 'paused', 'gateway', 'constructor'].includes(key))) {
    throw new Error('执行环境名称不合法或与保留名称冲突');
  }
  const ports = [port, ...Object.values(slots), inboxPort];
  if (new Set(ports).size !== ports.length ||
      !ports.every(p => Number.isSafeInteger(p) && p > 1024 && p <= 65535)) {
    throw new Error('请检查端口范围、重复值与收件箱保留端口');
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1 || !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 || timeoutMs > 2147483647 || typeof project !== 'string' || !project.trim() ||
      typeof model !== 'string' || !/^[^\s/]+$/.test(model)) throw new Error('项目、模型、容量或超时无效');
  return value;
}

export const settings = validate(read(new URL('settings.json', import.meta.url)));
export const slots = Object.keys(settings.slots);
export const ports = { hub: settings.port, ...settings.slots };

// 仅新建时分配。升级始终沿用管理员已登记的名称、端口和项目，避免旧会话被重新映射。
export function plan(count, installed) {
  if (count !== '' && (!/^[1-9]\d*$/.test(count) || Number(count) > 65535)) {
    throw new Error('账号数量须为正整数且不超过可用端口数');
  }
  if (installed) {
    validate(installed);
    if (count && Number(count) !== Object.keys(installed.slots).length) {
      throw new Error('升级不能改变已登记的账号数量');
    }
    return installed;
  }
  if (!count) return settings;
  const workers = {};
  let port = settings.port;
  for (let i = 1; i <= Number(count); i++) {
    if (++port === inboxPort) port++;
    if (port > 65535) throw new Error('可分配的端口不足');
    workers[i <= 26 ? String.fromCharCode(96 + i) : 'acct' + i] = port;
  }
  return validate({ ...settings, slots: workers });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [action, value] = process.argv.slice(2);
  if (action === 'plan') {
    const old = base + '/tools/settings.json';
    if (existsSync(base + '/.managed') && !existsSync(old)) throw new Error('既有配置缺失，请人工核对');
    console.log(JSON.stringify(plan(value, existsSync(old) ? read(old) : undefined)));
  } else if (action === 'layout') {
    const spec = validate(read(value));
    console.log(Object.keys(spec.slots).join(' '));
    console.log([spec.port, ...Object.values(spec.slots)].join(' '));
    console.log(inboxPort);
  } else if (action === 'worker') {
    if (!slots.includes(value)) process.exit(2);
  } else if (action === 'service') {
    if (!Object.hasOwn(ports, value)) process.exit(2);
  } else process.exit(2);
}
