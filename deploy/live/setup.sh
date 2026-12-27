#!/bin/bash
# 由单文件安装包或受信任的源码包调用。所有检查都在主机改动之前完成。
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
stop() { printf '司南安装已停止。%s\n' "$1" >&2; exit 2; }
mode=install
peer=
while (( $# )); do
  case "$1" in
    --check|--upgrade) [[ $mode == install ]] || stop '请只选择一种模式'; mode=${1#--} ;;
    --inbox) [[ -n "${2:-}" && -z $peer ]] || stop '请指定一台收件电脑的 Tailscale IPv4 或 off'; peer=$2; shift ;;
    *) stop '可用参数为 --check、--upgrade 和 --inbox <IPv4|off>' ;;
  esac
  shift
done
[[ $(uname -s) == Linux && $(uname -m) == x86_64 && -d /run/systemd/system ]] || stop '当前版本支持 systemd Linux x86_64'
for cmd in node npm curl systemctl systemd-run ss flock tailscale runuser useradd groupadd getent hostname install; do
  command -v "$cmd" >/dev/null || stop "缺少 $cmd"
done
[[ -x /usr/bin/node && -x /usr/bin/tailscale && -x /usr/sbin/runuser ]] || stop '缺少系统路径中的 Node、Tailscale 或 runuser'
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit(major>22 || (major===22 && minor>=18)?0:1)' || stop '需要 Node.js 22.18 或更高版本'
host=$(hostname)
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ && "$host" == "${SINAN_TARGET_HOST:-$host}" ]] || stop '主机名与预期不符'
export SINAN_TARGET_HOST="$host"
ip=$(tailscale ip -4) || stop '请先连接 Tailscale'
node --input-type=module - "$ip" "$peer" <<'JS'
import { isIPv4 } from 'node:net';
const [ip,peer]=process.argv.slice(2);
const ok=s=>isIPv4(s)&&s.startsWith('100.')&&Number(s.split('.')[1])>=64&&Number(s.split('.')[1])<=127;
if(!ok(ip) || (peer && peer!=='off' && (!ok(peer) || peer===ip))) {
  console.error('请核对中枢和收件电脑的不同 Tailscale IPv4 地址'); process.exit(2);
}
JS
ports=$(node --input-type=module -e 'import {ports} from "./deploy/live/paths.mjs";console.log(Object.values(ports).join(" "))')
base=/opt/sinan-live
inbox=/etc/sinan-live/hub/inbox.env
if [[ $mode != check ]]; then
  [[ $EUID == 0 ]] || stop '安装需要 sudo，检查可用 --check'
  exec 9>/run/sinan-install.lock
  flock -n 9 || stop '另一项安装正在进行'
fi
if [[ -e "$base" || -L "$base" ]]; then
  [[ $EUID == 0 ]] || stop '已有安装目录，请用 sudo 执行预检'
  [[ ! -L "$base" && -f "$base/.managed" && $(stat -c %u "$base") == 0 ]] || stop '目录已存在，请由管理员核对归属'
  if [[ -n $peer && $peer != off && ! -s $inbox ]]; then
    listening=$(ss -ltnH 'sport = :17685') || stop '无法检查收件箱端口'
    [[ -z "$listening" ]] || stop '端口 17685 已占用'
  fi
  if [[ $mode != upgrade ]]; then
    [[ -f /etc/sinan-live/hub/config.json && -L "$base/current" ]] || stop '已有部分安装，请核对后用 --upgrade 恢复'
    echo '检测到既有司南。本次未修改配置、账号或服务。更新须使用 --upgrade'
    exit 0
  fi
  for flag in /etc/sinan-live/paused /var/lib/sinan-live/guard-{a,b,c,d}/paused; do
    [[ ! -e "$flag" ]] || stop '授权已暂停，请先核对官方提示'
  done
  if [[ -e /etc/sinan-live/hub/config.json ]]; then
    cmp -s deploy/live/settings.json "$base/tools/settings.json" || stop '配置不同，请先核对已有映射'
    grep -Fxq "SINAN_HOME=/var/lib/sinan-live/hub/sinan" /etc/sinan-live/hub/env || stop '原调度环境异常'
    for user in hub a b c d; do
      [[ -f /etc/sinan-live/admin/$user && -f /var/lib/sinan-live/$user/paseo/config.json ]] || stop '原服务缺少配置或口令'
      [[ $user == hub || -f /etc/sinan-live/$user/binding ]] || stop '原环境缺少绑定'
    done
  fi
else
  [[ $mode != upgrade ]] || stop '未找到已有安装，首次安装不使用 --upgrade'
  for path in /var/lib/sinan-live /etc/sinan-live /etc/systemd/system/{sinan-live@.service,sinan-live@hub.service.d,sinan-verify@.service,sinan-verify@.socket}; do
    [[ ! -e "$path" && ! -L "$path" ]] || stop "路径冲突 $path"
  done
  for user in sinan-{hub,a,b,c,d}; do
    if getent passwd "$user" >/dev/null || getent group "$user" >/dev/null; then stop "用户或组已存在 $user"; fi
  done
  if getent group sinan-live >/dev/null; then stop '用户组 sinan-live 已存在'; fi
  if [[ -n $peer && $peer != off ]]; then ports="$ports 17685"; fi
  for port in $ports; do
    listening=$(ss -ltnH "sport = :$port") || stop '无法检查端口'
    [[ -z "$listening" ]] || stop "端口 $port 已占用"
  done
fi
printf '预检通过，目标主机 %s，Paseo 地址 %s，端口 %s\n' "$host" "$ip" "${ports%% *}"
if [[ $mode == check ]]; then exit 0; fi
exec 8>/run/sinan-enroll.lock
flock -n 8 || stop '有账号正在授权，请稍后再安装'
bash deploy/live/prepare.sh
bash deploy/live/bootstrap.sh
previous=$(readlink "$base/current" || :)
if [[ -f $inbox ]]; then cp -p "$inbox" "$base/.inbox.previous"; else rm -f "$base/.inbox.previous"; fi
if [[ -n $peer ]]; then
  {
    if [[ $peer != off ]]; then printf 'SINAN_INBOX_IP=%s\nSINAN_INBOX_PEER=%s\n' "$ip" "$peer"; fi
  } > "$inbox.new"
  chmod 600 "$inbox.new"
  mv "$inbox.new" "$inbox"
fi
if ! bash deploy/live/activate.sh; then
  if [[ -n $previous && -d $previous ]]; then
    ln -sfn "$previous" "$base/current"
    if [[ -f $base/.inbox.previous ]]; then
      cp -p "$base/.inbox.previous" "$inbox"
    else
      rm -f "$inbox"
    fi
    systemctl restart sinan-live@hub.service
    stop '调度插件和收件箱配置已回退。请核对服务、工具版本及账号状态'
  fi
  systemctl stop sinan-live@hub.service
  stop '首次启动未通过，调度端已停止。请核对后用 --upgrade 恢复'
fi
rm -f "$base/.inbox.previous"
printf '安装完成。执行 sudo /opt/sinan-live/bin/sinan info 查看接入说明\n'
