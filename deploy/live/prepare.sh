#!/bin/bash
# 只准备新的真实环境。保留所有已有 Paseo 和 Codex 安装。
set -euo pipefail
[[ "$EUID" == 0 && "$(hostname)" == "${SINAN_TARGET_HOST:?}" ]] || exit 2
base=/opt/sinan-live
data=/var/lib/sinan-live
config=/etc/sinan-live
group=sinan-live
(( $# > 0 )) || exit 2
accounts=(hub "$@")
umask 027
if [[ ! -f "$base/.managed" ]]; then
  for d in "$base" "$data" "$config" /etc/systemd/system/sinan-live@.service; do
    [[ ! -e "$d" && ! -L "$d" ]] || { echo "试点目录或单元已存在，停止"; exit 3; }
  done
  for name in "${accounts[@]}"; do
    if getent passwd "sinan-$name" >/dev/null || getent group "sinan-$name" >/dev/null; then exit 4; fi
  done
  if getent group "$group" >/dev/null; then exit 4; fi
  groupadd --system "$group"
  install -d -m 0750 -o root -g "$group" "$base" "$data" "$config"
  for name in "${accounts[@]}"; do
    user="sinan-$name"
    useradd --system --user-group --shell /usr/sbin/nologin --home-dir "$data/$name" --no-create-home -G "$group" "$user"
    install -d -m 0700 -o "$user" -g "$user" "$data/$name" "$data/$name/paseo"
    if [[ $name != hub ]]; then
      install -d -m 0700 -o "$user" -g "$user" "$data/$name/codex" "$data/$name/work"
    else
      install -d -m 0700 -o "$user" -g "$user" "$data/$name/sinan"
    fi
  done
  install -d -m 0700 "$config/admin"
  install -d -m 0750 -o root -g sinan-hub "$config/hub" "$config/hub/proofs"
  touch "$base/.managed"
fi
for name in "${accounts[@]}"; do
  [[ "$(getent passwd "sinan-$name" | cut -d: -f6)" == "$data/$name" ]] || exit 5
done
if [[ ! -d "$base/runtime" ]]; then
  stage=$(mktemp -d /var/tmp/sinan-setup.XXXXXXXX)
  trap 'rm -rf -- "$stage"' EXIT
  chown sinan-hub:sinan-hub "$stage"
  cd "$stage"
  clean=(runuser -u sinan-hub -- env -i HOME="$stage" PATH=/usr/bin:/bin)
  "${clean[@]}" npm install --prefix "$stage" --ignore-scripts --no-audit --no-fund --save-exact \
    --fetch-retries=2 --fetch-timeout=90000 --registry=https://registry.npmjs.org/ \
    @getpaseo/cli@0.18.2 @openai/codex@0.180.0
  "${clean[@]}" node node_modules/@getpaseo/cli/bin/paseo --version
  "${clean[@]}" node_modules/.bin/codex --version
  candidate=$(mktemp -d "$base/.runtime-XXXXXXXX")
  mv node_modules package*.json "$candidate/"
  chown -R root:"$group" "$candidate"
  chmod -R g+rX,go-w,o-rwx "$candidate"
  mv "$candidate" "$base/runtime"
  cd /
fi
