# Cicori Canvas

中文 | [English](./README.en.md)

本仓库为 Cicori Canvas 的公开源码仓库，采用源码可用许可（非开源），详见[许可证](#许可证)。

使用 **Cicori-只卖好模型**，享受无忧的代码服务。立刻使用Github登录：[Cicori Chorus](https://ai.cicori.com)

Cicori Canvas 是用于专业代码开发、通用智能体和多媒体创作的桌面应用。它使用可独立运行的 Cicori Coda 作为本地核心。

## 它是什么

- **桌面界面语言。** 在「设置 → 通用 → 语言」选择跟随系统（默认）、简体中文或 English。桌面版沿用已保存的选择，网页版仍跟随浏览器。
- **一套界面,两种用法。** 同一份 Vite + React + TypeScript 代码,既打包成 Windows / Linux 桌面应用,也构建为可部署的网页版(PWA)，用来远程操作你自己的设备。本服务在Cicori官网已可用。
- **桌面版自带本地服务。** 桌面应用是一个 Electron 外壳,只负责窗口与系统集成;首次启动会安装并管理本机的命令行核心 `coda`(`@cicori/coda`),对话和工具都由它在本机执行。核心有新版本时，设置页会提示，由你决定何时升级。
- **网页版只做远程。** 网页版不含设置页与桌面专属功能，通过 Cicori Conduit 连接到已配对的设备。
- **额度与余额。** 侧栏和「设置 → 用量」在余额上方显示可收起的云订阅额度，按供应商和时间窗口显示平均剩余比例。余额下方显示 Instant 免费额度进度条与刷新倒计时。云订阅需要支持额度汇总的 CLI 核心。
- **本地订阅。** 侧栏将本机登录的订阅与云订阅分开，可分别收起，也可单独收起某个本地账号。图标旁显示供应商返回的邮箱和订阅等级；第三方邮箱不传给远程网页端。
- **Instant 免费对话。** 站点提供 Instant 时，新用户默认使用它。额度用尽后，可等待刷新，或明确确认仅将当前会话切换至主 Agent。联网搜索和模型审核仍分别按正常规则计费。
- **长对话友好。** 历史按页加载，压缩点之前的内容可按需展开；重连只补缺失的部分。

## 下载

安装包发布在本仓库的 [Releases](https://github.com/CicoriOS/canvas/releases):

| 平台 | 文件 |
|---|---|
| Windows x64 | `Cicori-Canvas-Setup-<版本>.exe` |
| Linux x64 | `Cicori-Canvas-<版本>-x86_64.AppImage` |

Linux 上给 AppImage 添加执行权限后即可直接运行。启动时不注册桌面启动项或刷新桌面缓存。CLI 能直接启动时不要求另装 Bun；需要使用 AppImage 随附的 Bun 时，桌面会先将它安装到稳定路径。

AppImage 需要 Bun 且常规路径找不到时，会通过独立 Bash 探测交互式 Shell 中的 `bun`。若仍找不到且包内没有 Bun，可选择已有的 `bun` 可执行文件，或明确同意下载。

发现不兼容的 CLI 后台时，桌面会先询问是否接管。接管会中断该后台的会话，取消不会停止它。桌面和 CLI 需要使用支持这一接管流程的配套版本。

## 开发

需要 [Bun](https://bun.sh)。将 [Coda](https://github.com/CicoriOS/coda) 和 [共享词库](https://github.com/CicoriOS/i18n) 分别检出到 `../coda` 和 `../i18n`。远控使用 Coda 1.2.0 的 Edge 入口；旧版本地核心请先在设置中升级。

```sh
bun --cwd ../i18n install --frozen-lockfile
bun --cwd ../i18n run build
bun --cwd ../coda install --frozen-lockfile
bun install
bun run desktop            # Vite(热更新)+ Electron 窗口,使用内存演示后端
bun --bun run test         # 测试
bun --bun run typecheck    # 类型检查
bun --bun run build        # 构建网页版
```

插件宿主冒烟：在有 `xvfb-run` 的 Linux 容器中运行 `bun run build:desktop && bun run smoke:desktop-plugins`。该冒烟只加载内置夹具。验证 Git / Bun 安装与真实 Bubblewrap 隔离：`CGS_TEST_REQUIRE_PLUGIN_SANDBOX=1 bun --bun run test test/desktop/plugin-installer.test.mjs`，只使用临时状态和本地测试源。

桌面插件 API 定义见 [SDK](./packages/desktop-plugin-sdk/index.d.ts)。会话迁移插件启用后，可从「设置 → 系统 → 会话」打开。导入仅新增本地会话，不覆盖已有文件，也不修改源记录。

打包：在对应系统上运行 `bun run dist:win`(NSIS)或 `bun run dist:linux`(AppImage)。推送形如 `v0.3.0` 的 tag 会由 GitHub Actions 打包并创建 Release。

本地桌宠测试包用 `bun run dist:linux:whale` 构建，读取工作区上一级的 `cgs-whale-musume` 源码（或 `CICORI_WHALE_DIR`），输出到 `dist-desktop/whale/`。包内复用构建所用的 Linux x64 Bun，不另下载运行时。默认使用 `https://ai.cicori.com` 作为 bootstrap 入口，运行时通过 `/cgi/domains` 发现 API 域名。打开「设置 → 桌面体验插件 → 鲸鱼娘 → 设置」，将显示模式切到「总是显示」，即可在非 DeepSeek 会话中测试桌宠。

目录：

| 目录 | 内容 |
|---|---|
| `src/` | 全部界面(React),桌面与网页共用 |
| `src/desktop/` | 只属于桌面版的界面,网页构建中不包含 |
| `desktop/` | Electron 主进程与预加载,不放界面 |
| `bridge/` | 本地开发桥:在容器里启动 `coda --mode rpc-ui`,提供静态页面与 RPC WebSocket |

`bridge/` 默认只监听回环地址;任何能访问该端口的人都能控制智能体,请勿暴露到公网。

## 相关项目

- `coda`:命令行核心与 Cicori Conduit（设备端协议与远程连接）。
- `cgs-client-docs`:架构、协议与发布流程等设计文档,设计决策以它为准。

## 许可证

采用 [LICENSE](./LICENSE) 中的 Cicori Source-Available License（以 All Rights Reserved 为基础，非开源）：允许查看、克隆、本地构建和运行测试，仅用于个人评估、安全监督和准备 PR；禁止商业使用、生产/SaaS、再分发、竞争产品、AI/ML 训练及移除声明。第三方声明见 [NOTICE](./NOTICE)。

**反伪君子与反人类主义组织条款：** [LICENSE](./LICENSE) 第 3 节明确不授予任何 Prohibited Organization 及其人员、利益相关方（包括 Anthropic, PBC 及其关联方的任何员工、董事、股东、投资者、成员、受益人、承包商、代理等）任何许可或权利，包括连阅读代码的权益在理论上都不应享有；公开可访问不构成授权。

**禁止并拒绝任何 Claude 联合提交：** 包括 `Co-Authored-By: Claude`、Claude 生成或共同署名的 commit、PR、patch、issue 附件或其他贡献。

**提交 PR 即视为接受 [CLA](./CLA.md)；不认可请勿提交 PR。** 贡献者保留版权，并授予 Cicori 永久、全球、不可撤销、免费、可再许可的许可。

**Submitting a pull request is deemed acceptance of the [CLA](./CLA.md). If you do not accept it, do not submit a pull request.**
