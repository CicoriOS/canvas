# AGENTS.md

## 国际化纪律（强制）

所有需要国际化的用户界面文案统一在 `../i18n` 维护，产品仓只通过 `@cicorios/i18n` 引用共享词条并负责界面适配。禁止在产品仓新增或维护本地词典、内联多语文案、按语言分支拼句或手写翻译补丁。新增或修改词条须同批更新简体中文、英文及该命名空间支持的其他语言，保持键与占位符一致，在 `../i18n` 执行 `bun run check`。适用范围及品牌、用户内容等例外遵循 `../i18n/AGENTS.md`。

## 本仓库

本仓库是 Cicori Canvas 客户端。`main` 承接 `next` 的独立历史：目前实现为 Vite + React + TypeScript 的 Web SPA，源码位于 `src/`，不再内置旧版 ompweb。`legacy` 保留旧版基于 ompweb 的 Electron 实现。

## 设计文档在别处

跨仓库设计文档单独放在 **`../cgs-client-docs`**（与本仓库同级目录），不在本仓库内。涉及架构、协议、供应商适配、远程访问、发布流程、许可证的改动，动手前先读：

1. `../cgs-client-docs/README.md` 总目录与阅读顺序
2. `../cgs-client-docs/adr/` 已做出的决策与理由
3. `../cgs-client-docs/desktop/` 本仓库对应的文档：`architecture.md`、`tsp-renderer.md`、`web-client.md`、`ux-spec.md`、`account-billing.md`、`migration.md`、`release.md`
4. `../cgs-client-docs/cgsconnect/` 与本仓库有接口关系的 Coda / Conduit 文档（尤其 `protocol.md`、`client-profiles.md`、`remote.md`）

## 规则

- 文档是设计决策的唯一来源。代码与文档冲突时，先在文档里提出并解决，再改代码；不要让两边悄悄分叉。
- 做出新的架构决策，在 `../cgs-client-docs/adr/` 新增 ADR；不改写已有 ADR，被取代的标注「被取代」。
- 文档里标记 `[待验证 Vn]` 的结论不要当事实使用；验证后把结果写回 `../cgs-client-docs/VERIFICATION.md`。
- 文档里标记 `[未决 On]` 的事项需要所有者决定，不要自行选择。
- 术语以 `../cgs-client-docs/GLOSSARY.md` 为准（`coda`、`conduit`、`client profile` 等）。旧名 `cgsconnect` 保留为内部组件名；`legacy cgs-agent` 指旧的 Go 版本。
- 许可证：本仓库为公开的源码可用仓库，采用 `LICENSE` 中的 Cicori Source-Available License（非开源）；第三方声明见 `NOTICE`，PR 提交即视为接受 `CLA.md`。详见 `../cgs-client-docs/adr/0116-source-available-licensing-and-cla.md`。
- Coda 的发布号规则见 `../cgs-client-docs/adr/0044-release-numbers-minor-for-fixes.md`：修复发小版本 `N.M`；严禁自行提升大版本号 `N`；不推 tag，除非所有者同意。
- 与设备的 wire 协议不向后兼容：旧设备连不上是设计（ADR 0041），页面只提示升级，不要加回落到旧协议的路径。

## 当前代码里仍然有效的约定

- Web 客户端与宿主的共享契约集中在 `src/core/types.ts`；界面通过这套契约使用宿主能力，不直接依赖开发桥。
- `bridge/` 是本地开发桥。先构建 `dist/`，再运行 `bridge/run.sh`，由桥启动容器中的 `coda --mode rpc-ui`，提供静态页面、RPC WebSocket 和宿主 HTTP API。默认仅监听回环地址；任何能访问该端口的人都能控制 agent。
- `CICORI_BASE_URL` 可覆盖 Cicori 服务器地址，`STATE` 可指定用于保留 `~/.cicori` 的 Docker 卷；未指定时，容器的 home 是临时的。
- 桌面壳：`bun run desktop` 启动 Vite（HMR）加一个 Electron 窗口，窗口加载 `?demo`，用 `src/demo/` 的内存后端（三个预设会话）代替桥。`desktop/` 只有窗口与预加载，不放界面；所有界面都是 `src/` 的 React 代码，网页版的改动自动出现在桌面版。只属于某一端的功能必须用分支检测（`FEATURES`，桌面端可读 `window.cgsDesktop`），不要分叉文件。`src/demo/` 经动态导入，不进入网页产物。
- 运行时与包管理：**一律使用 `bun`**（运行脚本、安装依赖、构建与测试等），**禁止使用 `node` 和 `npm`**（如 `bun run ...`、`bun --bun run ...`、`bun install`）。
- 本地检查：`bun --bun run test`、`bun --bun run typecheck`、`bun --bun run build`。
- 试打包：在对应系统上运行 `bun install --frozen-lockfile` 后执行 `bun --bun run dist:linux`（AppImage）或 `bun --bun run dist:win`（NSIS）。GitHub Actions 的 `Package Desktop` 运行同样的命令，仅上传工作流产物，不发布 Release。
- 桌面开发期间，`bun.lock` 更新会重启 Vite 并重载渲染页，清除安装前缓存的依赖解析失败；普通界面改动仍由 HMR 更新。
