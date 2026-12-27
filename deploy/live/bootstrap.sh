#!/bin/bash
set -euo pipefail
[[ "$EUID" == 0 && "$(hostname)" == "${SINAN_TARGET_HOST:?}" ]] || exit 2
base=/opt/sinan-live
[[ -f "$base/.managed" ]] || exit 3
umask 027
spec=${1:?}
shift
(( $# > 0 )) || exit 2
if [[ -f /etc/systemd/system/sinan-gateway.service ]]; then systemctl stop sinan-gateway.service; fi
if [[ ! -e /etc/sinan-live/devices.json ]]; then
  printf '[]\n' | install -o root -g sinan-live -m 0640 /dev/stdin /etc/sinan-live/devices.json
fi
install -d -o root -g sinan-live -m 0750 "$base/tools"
install -D -o root -g root -m 0750 deploy/live/sinan "$base/bin/sinan"
install -o root -g sinan-live -m 0640 deploy/live/Mac.command.in "$base/tools/"
reload_check=0
cmp -s deploy/live/sinan-verify@.service /etc/systemd/system/sinan-verify@.service || reload_check=1
cmp -s deploy/live/identity.mjs "$base/tools/identity.mjs" || reload_check=1
install -o root -g sinan-live -m 0640 deploy/live/*.mjs "$base/tools/"
install -o root -g sinan-live -m 0640 "$spec" "$base/tools/settings.json"
install -o root -g root -m 0644 deploy/live/sinan-*.service deploy/live/*.socket /etc/systemd/system/
install -D -o root -g root -m 0644 deploy/live/hub.conf /etc/systemd/system/sinan-live@hub.service.d/limits.conf
node "$base/tools/configure.mjs"
systemctl daemon-reload
for s in "$@"; do
  systemctl enable --now "sinan-verify@$s.socket"
  systemctl enable "sinan-live@$s.service"
  systemctl restart "sinan-live@$s.service"
  if ((reload_check)); then systemctl try-restart "sinan-verify@$s.service"; fi
done
