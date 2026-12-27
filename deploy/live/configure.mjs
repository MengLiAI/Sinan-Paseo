import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { base, config, data, ports } from './paths.mjs';

const ip = execFileSync('/usr/bin/tailscale', ['ip', '-4'], { encoding: 'utf8' }).trim();
if (!/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(ip)) throw new Error('缺少私网地址');
const bcrypt = createRequire(base + '/runtime/node_modules/@getpaseo/server/package.json')('bcryptjs');
const disabled = ['claude','opencode','copilot','gemini','cursor','pi','kimi','hermes','antigravity',
  'goose','fx','grok','muse','hoplite'];
for (const [slot, port] of Object.entries(ports)) {
  const hub = slot === 'hub';
  const group = 'sinan-' + slot;
  const home = data + '/' + slot;
  const dir = config + '/' + slot;
  execFileSync('install', ['-d', '-m', '0750', '-o', 'root', '-g', group, dir]);
  function setting(name, text) {
    const file = dir + '/' + name;
    writeFileSync(file, text, { mode: 0o640 });
    execFileSync('chgrp', [group, file]);
  }
  if (!hub && !existsSync(dir + '/binding')) setting('binding', randomUUID());
  const path = home + '/paseo/config.json';
  const access = config + '/admin/' + slot;
  const listen = '127.0.0.1:' + port;
  const lines = [
    'PATH=' + (hub ? '' : base + '/runtime/node_modules/.bin:') + '/usr/bin:/bin',
    'PASEO_WEB_UI_ENABLED=true', 'PASEO_LISTEN=' + listen,
  ];
  if (hub) lines.push('SINAN_MODE=connected', 'SINAN_HOME=' + home + '/sinan',
    'SINAN_CONFIG=' + dir + '/config.json', 'SINAN_SOCKET_DIR=/run');
  setting('env', lines.join('\n') + '\n');
  if (existsSync(path)) {
    if (!existsSync(access) || !lstatSync(path).isFile()) throw new Error('试点配置不完整');
    continue;
  }
  if (execFileSync('ss', ['-ltnH', 'sport = :' + port]).length) throw new Error('试点端口已占用');
  if (!existsSync(access)) writeFileSync(access, randomBytes(24).toString('base64url') + '\n',
    { flag: 'wx', mode: 0o600 });
  const providers = Object.fromEntries(disabled.map(id => [id, { enabled: false }]));
  providers.codex = { enabled: !hub };
  const value = {
    daemon: {
      listen, hostnames: [ip, 'localhost', '127.0.0.1'],
      auth: { password: bcrypt.hashSync(readFileSync(access, 'utf8').trim(), 12) },
      relay: { enabled: false }, mcp: { enabled: false }, usage: { enabled: false },
      cors: { allowedOrigins: [port, ports.hub].flatMap(p => ['http://' + ip + ':' + p, 'http://127.0.0.1:' + p]) },
    },
    agents: { providers, metadataGeneration: { providers: [] }, resumeOnStartup: false },
    features: { webUi: { enabled: true }, dictation: { enabled: false }, voiceMode: { enabled: false } },
    pluginsEnabled: hub, plugins: hub ? { sinan: { source: 'directory', enabled: true, path: base + '/current' } } : {},
  };
  // 在目标 UID 下写入状态，root 不跟随执行用户可控的路径。
  execFileSync('/usr/sbin/runuser', ['-u', group, '--', '/usr/bin/node', '-e',
    'const fs=require("node:fs");fs.writeFileSync(process.argv[1],fs.readFileSync(0),{flag:"wx",mode:0o600})', path],
    { cwd: '/', input: JSON.stringify(value, null, 2), env: { PATH: '/usr/bin:/bin' } });
}
