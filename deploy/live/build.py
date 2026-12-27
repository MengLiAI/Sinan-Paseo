"""Build two reproducible, disjoint artifacts from an explicit file list."""
import base64
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'tmp/portable' / json.loads((ROOT / 'package.json').read_text())['version'] / 'packages'
META = 'package.json paseo-plugin.json OVERVIEW.md index.server.ts index.client.tsx'.split()
HUB = META + """
client/handoff.tsx client/open.ts client/screen.tsx shared/contracts.ts
server/dispatcher.ts server/handoff.ts server/live.ts server/paseo.ts server/policy.ts
server/runtime.ts server/simulation.ts server/store.ts server/trial-history.ts server/trial-provider.ts
""".split() + ['deploy/live/' + path for path in """
setup.sh prepare.sh bootstrap.sh activate.sh sinan hub.conf Mac.command.in
access.mjs gateway.mjs sinan-gateway.service
settings.json sinan-live@.service sinan-verify@.service sinan-verify@.socket
configure.mjs connect.mjs enroll.mjs identity.mjs launcher.mjs paths.mjs smoke.mjs
""".split()]
INBOX = META + ['shared/contracts.ts', 'server/pull.ts']
STUB = r'''#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
work=$(mktemp -d /tmp/sinan-installer.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
sed '1,/^__SINAN_PAYLOAD__$/d' "$0" | base64 -d >"$work/payload.tar.gz"
cd "$work"
echo '__SHA__  payload.tar.gz' | sha256sum --check --status || { echo '安装包校验失败' >&2; exit 1; }
tar -xzf payload.tar.gz --no-same-owner
if [[ ${1:-} == --verify && $# == 1 ]]; then echo '司南安装包校验通过'; exit 0; fi
bash deploy/live/setup.sh "$@"
exit 0
__SINAN_PAYLOAD__
'''


def source(path):
    file = ROOT / path
    if file.resolve() != file or not file.is_file():
        raise ValueError(path)
    if path == 'package.json':
        meta = json.loads(file.read_bytes())
        keep = ('name', 'private', 'version', 'type', 'engines')
        return (json.dumps({key: meta[key] for key in keep}, indent=2) + '\n').encode()
    return file.read_bytes()


def build_hub():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w') as archive:
        for name in HUB:
            data = source(name)
            item = tarfile.TarInfo(name)
            item.size = len(data)
            item.mode = 0o600
            archive.addfile(item, io.BytesIO(data))
    payload = gzip.compress(buf.getvalue(), mtime=0)
    header = STUB.replace('__SHA__', hashlib.sha256(payload).hexdigest())
    return header.encode() + base64.encodebytes(payload)


def build_inbox():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode='w') as archive:
        for name in INBOX:
            archive.writestr(zipfile.ZipInfo('sinan-inbox/' + name),
                             source('inbox/' + name), compress_type=zipfile.ZIP_DEFLATED)
    return buf.getvalue()


def main():
    version = json.loads(source('package.json'))['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version) or json.loads(source('inbox/package.json'))['version'] != version:
        raise ValueError('请核对两个插件版本')
    OUT.mkdir(mode=0o700, exist_ok=True, parents=True)
    files = {
        f'Sinan-Linux-{version}.run': build_hub(),
        f'Sinan-Inbox-{version}.zip': build_inbox(),
    }
    checks = []
    for name, data in files.items():
        path = OUT / name
        path.write_bytes(data)
        path.chmod(0o700 if name.endswith('.run') else 0o600)
        checks.append(f'{hashlib.sha256(data).hexdigest()}  {name}\n')
        print(path.relative_to(ROOT))
    (OUT / 'SHA256SUMS').write_text(''.join(checks), encoding='ascii')


if __name__ == '__main__':
    main()
