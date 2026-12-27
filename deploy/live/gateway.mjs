// 只转发到同端口回环上的 Paseo。第一关按真实来源和 Tailscale 设备判断，第二关由 Paseo 验证密码。
import { connect, createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { identify, localIP, readDevices } from './access.mjs';
import { ports } from './paths.mjs';

export function gateway(load, lookup) {
  let devices = load();
  const clients = new Map();
  const pending = new Map();
  function permitted(ip, id, service) {
    const row = devices.get(ip);
    return row && row.id === id && row.services.includes(service);
  }

  let failed = false;
  function refresh() {
    try {
      devices = load();
      failed = false;
    } catch {
      devices = new Map();
      if (!failed) console.error('设备清单不可用，暂停所有远程连接');
      failed = true;
    }
    for (const [socket, { ip, id, service }] of clients) {
      if (!permitted(ip, id, service)) socket.destroy();
    }
  }

  function listener(service, port) {
    return createServer({ pauseOnConnect: true }, async socket => {
      const ip = socket.remoteAddress;
      const id = devices.get(ip)?.id;
      if (!id || !permitted(ip, id, service)) return socket.destroy();
      let backend;
      socket.on('error', () => socket.destroy());
      socket.once('close', () => {
        clients.delete(socket);
        backend?.destroy();
      });
      clients.set(socket, { ip, id, service });
      try {
        if (!pending.has(ip)) pending.set(ip, lookup(ip).finally(() => pending.delete(ip)));
        if (await pending.get(ip) !== id || socket.destroyed || !permitted(ip, id, service)) {
          socket.destroy();
          return;
        }
        backend = connect({ host: '127.0.0.1', port });
        backend.on('error', () => backend.destroy());
        backend.once('close', () => socket.destroy());
        backend.once('connect', () => socket.pipe(backend).pipe(socket));
      } catch {
        // 身份服务失败与身份不符同样拒绝，不向管理员发送申请或通知。
        socket.destroy();
      }
    });
  }
  return { listener, refresh };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.getuid() === 0) process.exit(2);
  try {
    const ip = await localIP();
    const gate = gateway(readDevices, identify);
    process.on('SIGHUP', gate.refresh);
    setInterval(gate.refresh, 2000).unref();
    for (const [service, port] of Object.entries(ports)) {
      const server = gate.listener(service, port);
      server.on('error', () => {
        console.error('私网入口监听失败，请核查端口与服务隔离');
        process.exit(1);
      });
      server.listen(port, ip);
    }
  } catch {
    console.error('私网入口未启动，请核对 Tailscale 和设备清单');
    process.exit(1);
  }
}
