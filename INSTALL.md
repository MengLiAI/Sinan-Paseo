# 司南安装指南 · v0.4.1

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
paseo plugin install git:MengLiAI/Sinan-Paseo:inbox --ref v0.4.1 --home "$HOME\.paseo"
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
paseo plugin install git:MengLiAI/Sinan-Paseo --ref v0.4.1 --home "$HOME/.paseo"
paseo plugin ls sinan --home "$HOME/.paseo"
```

在左侧「司南」中选择模拟环境。必要时用 `paseo plugin reload sinan`，移除用 `paseo plugin remove sinan`，加相同的 `--home`。插件来源格式见 [Paseo 插件说明](https://paseo.sh/docs/plugins)。

## 新 Linux 中枢

仅用于已获管理员授权的新主机。需要 x86_64 Linux、systemd、系统路径中的 Node.js 22.18 以上、npm、curl、Tailscale 已连接及 npm 官方源可达。每个执行端单独运行 Paseo，另有调度端和私网准入服务。Tailscale 须支持 [whois --json](https://tailscale.com/docs/reference/tailscale-cli#whois)。限定本人受信设备访问，禁用公网转发。密码、绑定、项目和会话不随安装包迁移。

在全新空目录下载对应版本与校验文件。校验值防止文件损坏，信任仍取决于发布来源。管理员可先审阅仓库中的 [安装脚本](deploy/live/setup.sh)和 [打包程序](deploy/live/build.py)。不要把网络返回值直接交给 root 执行。

```bash
set -eu
base=https://github.com/MengLiAI/Sinan-Paseo/releases/download/v0.4.1
file=Sinan-Linux-0.4.1.run
curl -fLsS --proto '=https' --proto-redir '=https' -o "$file" "$base/$file"
curl -fLsS --proto '=https' --proto-redir '=https' -o SHA256SUMS "$base/SHA256SUMS"
grep -E '^[a-f0-9]{64}  Sinan-Linux-0\.4\.0\.run$' SHA256SUMS | sha256sum -c -
bash "$file" --verify
bash "$file" --check --accounts 6
```

示例为 6 个账号，按实际数量修改预检和安装命令中的数字。安装需要管理员权限，请确认主机和端口后执行。

```bash
sudo bash Sinan-Linux-0.4.1.run --accounts 6
```

- `--accounts N` 接受正整数。按顺序创建 A 到 Z，之后是 ACCT27、ACCT28 等。默认中枢端口为 17680，执行端依次分配，始终跳过收件箱的 17685。以 6 个为例，E 使用 17686，F 使用 17687。省略参数时使用 [settings.json](deploy/live/settings.json) 的示例清单。实际容量受空闲端口、系统资源及账号使用资格限制。
- 程序位于 `/opt/sinan-live`，管理配置位于 `/etc/sinan-live`，状态位于 `/var/lib/sinan-live`。安装过程从 npm 获取 Paseo 0.18.2 和 Codex CLI 0.180.0。每个执行端有独立的 Linux 用户、身份绑定、密码和工作目录。请勿复制其他登录目录。
- 运行 `sudo /opt/sinan-live/bin/sinan info` 查看服务清单和端口。账号持有人亲自在可信终端执行 `sudo /opt/sinan-live/bin/sinan login a`，逐个替换为对应的小写名称，完成官方登录。用 `sudo /opt/sinan-live/bin/sinan status` 核验。遇到 403、设备或订阅限制立即停止，不换号重试。

## 管理员管理设备

**新中枢的远程设备清单初始为空。** 仅主机管理员能操作清单。客户端没有申请接口，也不会发出审批通知。账号本人登录 Codex、管理员授权设备及该设备使用 Paseo 密码是三个独立步骤。

1. 仅在受信任的 Tailscale 网络使用。管理员核对设备归属和私网 IPv4，先用 [Tailscale 规则](https://tailscale.com/docs/features/access-control/grants)收紧网络范围。在管理员终端设置 `DEVICE`，取值为本人设备的 Tailscale IPv4。不要授权收件电脑。
2. 确认需要的服务后主动放行。下列示例授权中枢和 A。重复执行 `grant` 会替换该设备全部授权，服务名区分大小写。**中枢 hub 可以间接使用所有已接入账号。** 只允许连接某个执行端时，仅授权该执行端，不交付中枢密码。Paseo 可操作相应用户的文件与终端，仅限本人可信设备。

```bash
sudo /opt/sinan-live/bin/sinan grant "${DEVICE:?}" hub a
sudo /opt/sinan-live/bin/sinan devices
```

3. 管理员通过受信渠道单独交付对应的 Paseo 密码。下例只适用于已验证 SSH 主机密钥并能运行对应 sudo 命令的本人 Mac，`TARGET` 为管理员 SSH 目标。按需将 `hub` 换成执行端小写名称。请避免剪贴板同步和历史记录，用完立即清除。禁止通过聊天、URL 或源码传递密码。

```bash
ssh -T -o StrictHostKeyChecking=yes "${TARGET:?}" 'sudo -n /opt/sinan-live/bin/sinan copy hub' | pbcopy
```

4. 撤销时运行下行命令。撤销会断开该设备经网关建立的连接，不删除任务或终止已在运行的工作。设备遗失或口令泄露时还应从私网移除该设备、核对其他授权并更换受影响的密码。

```bash
sudo /opt/sinan-live/bin/sinan revoke "${DEVICE:?}"
```

私网入口只转发列入清单、地址和 Tailscale 节点身份均匹配的服务连接。每次新连接核对来源，身份服务不可用时拒绝连接。Paseo 继续验证本服务密码。清单只保存设备地址、节点标识和服务名。地址变化后先撤销旧条目，再核对设备并发放授权。清单控制设备到服务的访问，同机用户共享设备身份。回环访问、主机管理员和独立 SSH 隧道不经过此网关，请保护主机本身，禁止其他代理及公网转发。

0.4.1 兼容部分 Tailscale 版本在 `whois --json` 中省略 `MachineAuthorized` 的情况。此时请保持目标设备在线。主机还会使用 `tailscale status --json` 核对当前网络映射中的公钥、稳定节点标识与私网地址。明确拒绝、过期、查询失败或身份不符时均不放行。此校验不会添加授权。

## 已有中枢的普通客户端

无需安装本机插件。等管理员提供地址、端口和密码后，在受信设备用 [Paseo 添加服务器 → 直接连接](https://paseo.sh/docs/server/remote-access)。当前私网 HTTP 部署不勾选 SSL。打开「司南」手动选择账号或查看推荐。打开已有会话需要对应执行端的授权和独立密码。缺少授权时停止，客户端无法发起申请。

## 升级与停用

- 安装器检测到完整实例后默认退出。显式升级使用 `sudo bash Sinan-Linux-0.4.1.run --upgrade`。请先核对发布来源和校验值，保留独立管理员 SSH 通道，确认没有在途任务或登录，并安排维护窗口。升级会重启司南服务并断开连接。沿用已安装的账号数、端口、工作区、密码和绑定。禁止在升级时改写账号数量。更改现有主机的账号数需要单独迁移。
- 从 0.4.0 升级保留原授权清单。首次从没有准入网关的版本升级，原密码仍然有效，**远程设备需由管理员重新放行**。升级成功后核实每个 Paseo 只监听回环，私网同端口由 `sinan-gateway.service` 接管。先验证未授权设备被拒，再授权可信设备。若失败，保持私网入口关闭并检查本机监听和服务状态。插件启动失败会尝试回退旧插件与收件配置，工具、服务定义及数据库不自动回退。
- 收件服务默认关闭。网络隔离验收后，可在升级命令后加 `--inbox <收件设备的私网 IPv4>`，关闭用 `--inbox off`。收件设备与调度授权设备互斥。安装器不会修改防火墙或 Tailscale 策略。
- 停用前先清点任务并保留数据。先停私网入口，在维护窗口停止调度端 `sinan-live@hub`、各执行端 `sinan-live@<名称>`、`sinan-verify@<名称>.socket` 与核验服务。保留账号和状态目录。
