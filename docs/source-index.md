# Twin Stars Studio 全部源码索引

本仓库已公开，无需登录即可浏览和克隆。当前发布版本为 **0.1.86**。本次同时补齐本机保留的开发工作区、早期技能与适配器、设计原型和历史维护脚本。

| 内容 | 入口 | 版本与用途 |
| --- | --- | --- |
| 当前源码 | [main](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/main) | 应用版本 0.1.86。 |
| 固定版本 | [v0.1.86](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/v0.1.86) | 原始源码提交 `d46549e9b59defa50fe164d50157fd9638195c08`。 |
| 开发工作区 | [0.1.82 快照](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/codex/studio-workspace-20261203) · [构建说明](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/codex/studio-workspace-20261203/BUILDING.md) | 提交 `ff72450784afa99c7913fc4750d642643d9996c3`；508 个文件及 1 个第三方子模块。 |
| 早期开发工作区 | [0.1.27 快照](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/codex/studio-workspace-0.1.27-20261203) | 提交 `474962f9c2e21940e7a1c3795a6e4194853eddd2`；403 个文件，保留旧架构技能、适配器和未提交的开发改动。 |
| 初始版本 | [0.1.1 原始分支](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/codex/bootstrap-original) | 独立初始提交 `0809668f8fdd0ac3e898b73213298ba3e345920d`；94 个文件。 |
| 其他历史版本 | [版本标签](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tags) · [提交历史](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/commits/main/) · [全部分支](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/branches) | 包括后来调整或移除的功能源码。 |
| 0.1.86 构建说明 | [building-v0.1.86.md](building-v0.1.86.md) | 环境、依赖、测试、打包与运行资源说明。 |
| 0.1.86 源码及脱敏完整工程 | [交付附件](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/source-handoff-v0.1.86-45982373801-1) | 两份 ZIP、构建说明、脱敏与验收报告、SHA-256 清单。 |
| Office 运行资源 | [studio-runtime-v1](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/studio-runtime-v1) | 固定档案与哈希；完整脱敏工程已经包含所需 Office 资源。 |

开发归档保留各自的原版本号，不覆盖 main，也不构成客户端版本更新。

## 源码范围

- `src/`、`desktop/`、`server/`：界面、桌面服务及模型适配。
- `tests/`、`scripts/`、根目录构建配置和锁文件：测试、构建及维护工具。
- `public/`：应用静态素材。
- 0.1.82 快照还包含 22 份 HTML/CSS/JavaScript 设计原型、`docs/prototypes/twin-stars-workbench.html` 和历史维护脚本。
- 0.1.27 快照与历史版本保留 `resources/skills/`、`resources/adapters/` 及其固定版本清单；112 项技能文件已逐项核对哈希。
- 0.1.82 快照的 `.design-rules` 为公开第三方子模块，保留固定提交及上游来源。

本次新增归档排除了浏览器配置与 Cookie、真实用户项目、凭据、私有会话说明、日志、设计验收截图、依赖缓存和生成产物。设计 HTML 中的内嵌图片已核对为现有公开示例素材；少数对比页面引用的验收截图不随源码提供。历史维护脚本可能读取应用配置、修改安装目录或发出真实 API 请求，不能作为默认构建步骤批量执行。

LibreOffice、Python 和模型权重等第三方运行资源不作为 Studio 自有源码提交到 Git；当前版本的 Office 获取方式见构建说明。被移除的旧功能源码仍可在上述历史分支和标签中查阅。

## 获取与验证

当前版本：

```powershell
git clone --recurse-submodules https://github.com/ThereisnoholidayonFriday/twin-stars-studio.git
cd twin-stars-studio
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

开发快照请另行克隆到新目录：

```powershell
git clone --recurse-submodules --branch codex/studio-workspace-20261203 https://github.com/ThereisnoholidayonFriday/twin-stars-studio.git twin-stars-studio-workspace
git clone --branch codex/studio-workspace-0.1.27-20261203 https://github.com/ThereisnoholidayonFriday/twin-stars-studio.git twin-stars-studio-archive
```

2026-12-03 验证：0.1.82 快照使用 Node.js 24.22.3、pnpm 11.25.0，在独立副本中安装锁定依赖，**41 个测试文件、396 项测试全部通过，TypeScript 检查和 Vite 生产构建通过**。构建有大文件分块提示；本次未重新打包桌面安装器或运行真实 API 验收。

0.1.27 与 0.1.1 用于历史源码归档，本次未重新执行其测试和构建。0.1.86 完整脱敏工程的既有验收记录见交付附件 `VALIDATION.json`。

源码公开不改变现有 `UNLICENSED` 声明，第三方组件保留各自许可证。本次上传不发布客户端更新。
