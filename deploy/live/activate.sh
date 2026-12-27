#!/bin/bash
# 只更新真实调度插件。原有服务、试用服务和执行实例均不重启。
set -euo pipefail
[[ "$EUID" == 0 && "$(hostname)" == "${SINAN_TARGET_HOST:?}" ]] || exit 2
base=/opt/sinan-live
[[ -f "$base/.managed" ]] || exit 3
[[ ! -e /etc/sinan-live/paused ]] || { echo '授权已暂停'; exit 4; }
umask 027
release=$(mktemp -d "$base/release-XXXXXXXX")
cp -R client server shared index.server.ts index.client.tsx package.json paseo-plugin.json OVERVIEW.md "$release/"
chown -R root:sinan-hub "$release"
chmod -R u=rwX,g=rX,o= "$release"
ln -s "$base/runtime/node_modules" "$release/node_modules"
if [[ -L "$base/current" ]]; then ln -sfn "$(readlink "$base/current")" "$base/previous"; fi
ln -sfn "$release" "$base/current"
systemctl enable sinan-live@hub.service
systemctl restart sinan-live@hub.service
cd "$base/tools"
port=$(node -p 'require("./settings.json").port')
for attempt in {1..45}; do
  status=$(curl -s --noproxy '*' --max-time 2 -w '%{http_code}' -o /dev/null "http://127.0.0.1:$port/api/status") || :
  # HTTP 可能比 WebSocket 先就绪。仅等待本机调度服务加载，不重试账号授权。
  if [[ "$status" == 401 ]] && node smoke.mjs --ready; then
    if [[ ! -e /etc/sinan-live/hub/config.json ]]; then node connect.mjs; fi
    node smoke.mjs
    exit 0
  fi
  sleep 1
done
echo '调度服务未通过鉴权检查' >&2
exit 1
