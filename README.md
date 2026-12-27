# 司南 · Sinan for Paseo

司南是 Paseo 的多账号调度插件。管理员按需设置执行端数量，每个账号使用独立的 Linux 用户和 Paseo 实例。你可以手选执行端、查看推荐、派发任务或继续原会话。家里 Windows 可以只收待办文字，由本地用户决定是否使用自己的模型。

**0.4.1** 修复了部分 Tailscale 设备被误拒的问题。省略授权字段时，主机会从当前私网设备列表交叉核对在线节点身份。设备仍需管理员授权和独立密码。

支持在新装时指定账号数量，例如 `--accounts 3` 或 `--accounts 6`。新版 Linux 中枢默认不允许远程设备接入。只有管理员可以在主机上授权、变更或撤销设备，客户端没有申请入口，未获授权的连接不会通知管理员。详见[管理员操作](INSTALL.md#管理员管理设备)。

## 先选这台设备的用途

| 现在要做什么 | 最短路径 |
| --- | --- |
| 用 Mac 或手机访问已有中枢 | 管理员放行设备并交付密码后，在受信任的 Paseo 客户端添加中枢。客户端无需再装调度插件 |
| 用现有 Paseo 试用调度 | 在插件来源中填 `git:MengLiAI/Sinan-Paseo`。默认离线演示，不调用真实账号 |
| 在新 Linux 主机上部署多账号中枢 | 使用 [Linux 中枢安装包](https://github.com/MengLiAI/Sinan-Paseo/releases/latest)，先做预检，再由管理员安装。由本人逐个完成官方授权 |
| 家里 Windows 只收待办 | 在 Windows 本地 Paseo 的插件来源中填 `git:MengLiAI/Sinan-Paseo:inbox`。不要把 Windows 与中枢互相配对 |

## 让本机 Agent 安装

复制下面一句，保留所需的一个角色。源码和安装包公开，每台设备的访问权限与账号由本人单独配置。

```text
请阅读 https://github.com/MengLiAI/Sinan-Paseo/blob/main/INSTALL.md，按「Windows 收件箱」角色在本机安装司南并核对运行状态。不要改动其他主机和服务，不读取或回传我的密码、登录数据和文件。
```

其他可选角色为「离线演示」和「新 Linux 中枢」。[完整安装与卸载说明](INSTALL.md)包含固定版本命令、网络限制和验证步骤。

[Paseo 插件是受信代码](https://paseo.sh/docs/reference/plugins)，安装前请核对来源、版本和权限。此项目独立发布，未通过 Paseo 插件目录审核。安装测试使用 Linux 上的 Paseo CLI 0.18.2 和 0.18.39、临时 Git 仓库和隔离进程。尚未完成 Windows 实机、不同移动客户端或全新生产中枢的端到端验收。
