import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { ports, slots } from './paths.mjs';

const [ip, algorithm, key, target, user, identity = 'default'] = process.argv.slice(2);
const name = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value);
if (!isIPv4(ip) || !/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)
  || algorithm !== 'ssh-ed25519' || !/^[A-Za-z0-9+/]{68}$/.test(key)
  || !name(target) || !name(user) || !name(identity)) throw new Error('主机信息不完整');
const options = identity === 'default' ? '' : '-o IdentitiesOnly=yes -i "$HOME/.ssh/' + identity + '"';
let script = readFileSync(new URL('Mac.command.in', import.meta.url), 'utf8')
  .replaceAll('__HOST__', ip).replace('__HOST_KEY__', algorithm + ' ' + key)
  .replaceAll('__TARGET__', target).replace('__USER__', user).replace('__IDENTITY__', options);
script = script.replaceAll('__SLOTS__', slots.join(' '))
  .replaceAll('__PORTS__', slots.map(slot => ports[slot]).join(' '))
  .replaceAll('__HUB__', String(ports.hub));
if (/__[A-Z_]+__/.test(script)) throw new Error('端口未配置');
process.stdout.write(script);
