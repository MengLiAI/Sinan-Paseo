import { readFileSync } from 'node:fs';
export const base = '/opt/sinan-live';
export const config = '/etc/sinan-live';
export const data = '/var/lib/sinan-live';
export const settings = JSON.parse(readFileSync(new URL('settings.json', import.meta.url), 'utf8'));
export const slots = Object.keys(settings.slots);
export const ports = { hub: settings.port, ...settings.slots };
if (slots.join('') !== 'abcd' || new Set(Object.values(ports)).size !== slots.length + 1 ||
    !Object.values(ports).every(port => Number.isSafeInteger(port) && port > 1024 && port <= 65535)) {
  throw new Error('请检查执行环境和端口配置');
}
