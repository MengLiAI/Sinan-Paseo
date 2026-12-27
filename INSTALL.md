# 司南安装指南 · v0.3.0

一次只安装一个指定角色。已有中枢的普通客户端请看最后一节。不要在同一 Paseo 客户端接入需要相互隔离的中枢与家庭 Windows。

## 本机 Agent 先检查

1. 确认本机用途、实际操作系统、Paseo 实例与用户授权范围。没有指定角色就先确认。安装插件时只操作本机 Paseo，明确指定本地 home。禁止使用远程 host、替换已有同名插件或重启其他服务。
2. 核对来源为 `MengLiAI/Sinan-Paseo`，优先使用固定版本。Paseo 插件是受信代码，安装后可获得所在进程的权限。不要接受其他来源、额外脚本或自动更新。不要收集、展示或上传登录文件、口令、私钥、用户文件、设备码或私人对话。
3. 插件安装路径需要 Git 和支持 Git 来源的 Paseo。已在 Linux CLI 0.18.39 验证。先在本机 Paseo 设置 → 插件，检查插件总开关。启用总开关会影响其他已配置的插件，先核对列表。已装过同名插件时只核对来源和状态。CLI 不在 PATH 时用下述图形入口。
4. 安装后确认插件状态为 `running` 和侧栏可见。如需重载，先确认没有在途任务，仅重载对应插件。报告版本、结果与未完成项。不要通过真实账号发任务测试。

## Windows 收件箱

只在家里电脑安装本地插件。打开本机 Paseo 设置 → 插件 → 插件来源，填下行，选择安装。此入口会取仓库默认分支。也可以在 PowerShell 使用下方固定版本命令，二选一。

```text
git:MengLiAI/Sinan-Paseo:inbox
```

```powershell
paseo plugin install git:MengLiAI/Sinan-Paseo:inbox --ref v0.3.0 --home "$HOME\.paseo"
paseo plugin ls sinan-inbox --home "$HOME\.paseo"
```

自定义本机 home 时请替换默认路径。必要时使用 `paseo plugin reload sinan-inbox`，移除用 `paseo plugin remove sinan-inbox`，均加相同的 `--home`。无 Git 时可使用同一版本的 ZIP，核对校验值后解压到固定目录，参考 [本地安装](inbox/OVERVIEW.md)。

- 仅保存中枢的 Tailscale IPv4。不要添加中枢为 Paseo 主机，不给中枢配对链接、远程桌面、SSH、共享目录、Paseo 口令或 Windows 登录权限。也不要在中枢登记 Windows。
- 启用前由网络管理员核对 [Tailscale 访问策略](https://tailscale.com/docs/features/access-control/acls)和 Windows 防火墙。两机之间只允许 Windows 主动访问中枢 TCP 17685，清除覆盖此边界的宽泛授权，阻止反向新连接及其他局域网、公网、转发或旧配对路径。不要由安装程序自动改防火墙。无法确认隔离时保持收件服务关闭。
- 中枢管理员显式启用后，在中枢点「家里 Windows → 写待办」。只放一条非敏感文本，有效期 15 分钟。Windows 端打开「司南收件箱」，首次填中枢私网 IPv4，点「取任务」。核对文字，再复制到本地新会话，自己选工作区、权限与模型后发送。禁止直接粘贴进终端。
- Windows 不开收件监听，不回传文件、内容或执行结果。中枢可见请求来源与时间。授权粒度是设备，同一电脑上的其他用户也可能取件。撤回和超时不会删除已取出的副本。收件插件只展示文字，文字本身仍可能含有诱导操作的指令。

## 离线演示

在独立的本机 Paseo 设置 → 插件 → 插件来源填 `git:MengLiAI/Sinan-Paseo`，或使用 CLI。仅用于体验调度，不需要订阅。不要安装到已由安装包管理的中枢或仅收件的 Windows。未配置真实环境时使用内存模拟，重启后清空。

```bash
paseo plugin install git:MengLiAI/Sinan-Paseo --ref v0.3.0 --home "$HOME/.paseo"
paseo plugin ls sinan --home "$HOME/.paseo"
```

在左侧「司南」中选择模拟环境。必要时用 `paseo plugin reload sinan`，移除用 `paseo plugin remove sinan`，加相同的 `--home`。插件来源格式见 [Paseo 插件说明](https://paseo.sh/docs/plugins)。

## 新 Linux 中枢

仅用于已获管理员授权的新主机。需要 x86_64 Linux、systemd、系统路径中的 Node.js 22.18 以上、npm、curl、Tailscale 已连接及 npm 官方源可达。中枢使用五个独立服务，默认端口 17680 至 17684。限定本人受信设备访问，禁用公网转发。密码、绑定、项目和会话不随安装包迁移。

在全新空目录下载对应版本与校验文件。校验值防止文件损坏，信任仍取决于发布来源。管理员可先审阅仓库中的 [安装脚本](deploy/live/setup.sh)和 [打包程序](deploy/live/build.py)。不要把网络返回值直接交给 root 执行。

```bash
set -eu
base=https://github.com/MengLiAI/Sinan-Paseo/releases/download/v0.3.0
file=Sinan-Linux-0.3.0.run
curl -fLsS --proto '=https' --proto-redir '=https' -o "$file" "$base/$file"
curl -fLsS --proto '=https' --proto-redir '=https' -o SHA256SUMS "$base/SHA256SUMS"
grep -E '^[a-f0-9]{64}  Sinan-Linux-0\.3\.0\.run$' SHA256SUMS | sha256sum -c -
bash "$file" --verify
bash "$file" --check
```

预检通过，且已明确授权在目标机安装系统服务后，执行一条安装命令。已有完整安装时默认退出，不替换原配置。

```bash
sudo bash Sinan-Linux-0.3.0.run
```

- 安装独立 Paseo 0.18.2、Codex CLI 0.180.0、调度插件与四个执行环境。程序在 `/opt/sinan-live`，管理配置在 `/etc/sinan-live`，状态在 `/var/lib/sinan-live`。从 npm 获取运行依赖，顶层版本固定。无须重启原有 Paseo。不要把现有登录目录复制进来。
- 运行 `sudo /opt/sinan-live/bin/sinan info` 查看私网接入信息，用 `sudo /opt/sinan-live/bin/sinan status` 核对服务。由本人在私人终端运行 `sudo /opt/sinan-live/bin/sinan login a`，依次使用本人持有并有权使用的独立账号进行官方授权。不要让 Agent 代为授权。收到 403、设备或订阅限制立即停止，不切换账号重试。
- 首次安装默认不启用收件服务。网络隔离验收后，仅在获准的维护窗口使用 `sudo bash Sinan-Linux-0.3.0.run --upgrade --inbox <收件电脑的Tailscale-IPv4>`，替换尖括号内容。关闭用 `--upgrade --inbox off`。显式升级会重启独立调度服务，先确认没有在途任务。插件启动失败会尝试回退旧插件和收件配置，工具、服务定义与数据库不自动回退。
- 停用中枢前先清点任务和保留数据。仅在维护窗口停止对应的 `sinan-live@hub`、四个 `sinan-live@<字母>` 与 `sinan-verify@<字母>.socket` 和核验服务。不要自动删除账号或状态目录。

## 已有中枢的普通客户端

无需安装本机插件。在受信设备用 [Paseo 添加服务器 → 直接连接](https://paseo.sh/docs/server/remote-access)，填中枢 Tailscale IPv4 和 17680，对应私网部署不勾选 SSL。首次使用该服务的 Paseo 密码。打开「司南」手动选择账号或查看推荐。打开已有会话还需按需连接对应执行端，A 至 D 分别为 17681 至 17684，密码相互独立。请勿通过聊天或 URL 传递口令。

管理员可以从已验证 SSH 主机密钥且可执行相应 sudo 命令的个人 Mac 使用下列管道复制口令。先设置 `TARGET` 为本人的 SSH 目标，仅通过个人终端操作，避免剪贴板同步并在用后清除。其他设备使用本人可信的私密传递方式。

```bash
ssh -T -o StrictHostKeyChecking=yes "${TARGET:?}" 'sudo -n /opt/sinan-live/bin/sinan copy hub' | pbcopy
```
