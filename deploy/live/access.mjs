// 管理操作仅由主机上的 root 执行。Paseo 插件和网络客户端没有写入入口。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isIPv4 } from 'node:net';
import { randomUUID } from 'node:crypto';
import { chmodSync, chownSync, existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config, ports } from './paths.mjs';

const run = promisify(execFile);
const file = config + '/devices.json';
export const privateIP = ip => typeof ip === 'string' && isIPv4(ip) &&
  /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);

export async function localIP() {
  const { stdout } = await run('/usr/bin/tailscale', ['ip', '-4'], { timeout: 4000 });
  const ip = stdout.trim();
  if (!privateIP(ip)) throw new Error('缺少私网地址');
  return ip;
}

function current(node) {
  return node && !node.Expired &&
    (!Object.hasOwn(node, 'MachineAuthorized') || node.MachineAuthorized === true) &&
    (node.KeyExpiry === undefined ||
    (typeof node.KeyExpiry === 'string' && Date.parse(node.KeyExpiry) > Date.now()));
}

export async function identify(ip, query = run) {
  if (!privateIP(ip)) throw new Error('设备地址无效');
  const { stdout } = await query('/usr/bin/tailscale', ['whois', '--json', ip], { timeout: 4000 });
  const node = JSON.parse(stdout).Node;
  if (!current(node) || !Array.isArray(node.Addresses) || !node.Addresses.includes(ip + '/32') ||
      typeof node.StableID !== 'string' || !node.StableID.trim()) throw new Error('无法确认设备身份');
  // 部分版本对已连接的对端也省略该字段。仅在当前网络映射能独立确认同一在线节点时接受。
  if (node.MachineAuthorized !== true) {
    if (typeof node.Key !== 'string' || !node.Key.trim())
      throw new Error('无法确认设备身份');
    const status = await query('/usr/bin/tailscale', ['status', '--json'], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 });
    const net = JSON.parse(status.stdout);
    const peer = net.Peer?.[node.Key];
    if (net.BackendState !== 'Running' || !current(peer) || peer.Online !== true ||
        peer.InNetworkMap !== true || peer.ID !== node.StableID || peer.ID === net.Self?.ID ||
        (peer.PublicKey !== undefined && peer.PublicKey !== node.Key) ||
        !Array.isArray(peer.TailscaleIPs) || !peer.TailscaleIPs.includes(ip)) {
      throw new Error('无法确认设备身份');
    }
  }
  return node.StableID;
}

export function checkDevices(rows) {
  if (!Array.isArray(rows)) throw new Error('缺少设备清单');
  const devices = new Map();
  const ids = new Set();
  for (const { ip, id, services } of rows) {
    if (!privateIP(ip) || typeof id !== 'string' || !id.trim() || devices.has(ip) || ids.has(id) ||
        !Array.isArray(services) || services.length === 0 || new Set(services).size !== services.length ||
        !services.every(s => typeof s === 'string' && Object.hasOwn(ports, s))) {
      throw new Error('设备清单无效');
    }
    devices.set(ip, { ip, id, services });
    ids.add(id);
  }
  return devices;
}

export function readDevices() {
  const info = lstatSync(file);
  if (!info.isFile() || info.uid !== 0 || (info.mode & 0o027)) throw new Error('设备清单权限异常');
  return checkDevices(JSON.parse(readFileSync(file, 'utf8')));
}

function save(devices) {
  const rows = [...devices.values()];
  checkDevices(rows);
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, JSON.stringify(rows) + '\n', { mode: 0o600, flag: 'wx' });
  chownSync(temp, 0, lstatSync(config).gid);
  chmodSync(temp, 0o640);
  renameSync(temp, file);
}

async function admin(action, ip, ...services) {
  if (process.getuid() !== 0) throw new Error();
  const devices = readDevices();
  if (action === 'devices' && !ip) {
    console.log('已授权设备', devices.size);
    for (const row of devices.values()) console.log(row.ip, row.services.join(' '));
    return;
  }
  if (!privateIP(ip)) throw new Error();
  if (action === 'inbox' && !services.length) {
    if (devices.has(ip)) throw new Error();
    return;
  }
  if (action === 'revoke' && !services.length) {
    if (!devices.delete(ip)) throw new Error();
  } else if (action === 'grant' && services.length) {
    const inbox = config + '/hub/inbox.env';
    if (ip === await localIP() || (existsSync(inbox) &&
        readFileSync(inbox, 'utf8').split('\n').includes('SINAN_INBOX_PEER=' + ip))) throw new Error();
    const id = await identify(ip);
    if (devices.has(ip) && devices.get(ip).id !== id) throw new Error();
    devices.set(ip, { ip, id, services });
  } else throw new Error();
  save(devices);
  try {
    await run('/usr/bin/systemctl', ['reload', 'sinan-gateway.service'], { timeout: 10000 });
    console.log('设备清单已更新。客户端仍须使用对应的 Paseo 密码。');
  } catch {
    console.error('清单已保存，但重载未确认。请核对网关状态和连接。');
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { await admin(...process.argv.slice(2)); }
  catch {
    console.error('操作被拒绝。请核对设备身份、服务名、收件箱隔离和清单权限。');
    process.exitCode = 2;
  }
}
