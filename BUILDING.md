# 开发工作区快照构建说明

本说明适用于 `codex/studio-workspace-20261203` 分支，应用版本保留为 **0.1.82**。需要稳定版时请使用 [0.1.86 构建说明](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/main/docs/building-v0.1.86.md)。

## 环境与获取

建议使用 Windows 10/11 x64、Node.js 24.x、PowerShell 7，以及 `package.json#packageManager` 指定的 pnpm **11.25.0**。首次安装依赖需要联网。请使用独立的可写目录，为依赖和构建输出预留数 GB 空间。

```powershell
git clone --recurse-submodules --branch codex/studio-workspace-20261203 https://github.com/ThereisnoholidayonFriday/twin-stars-studio.git twin-stars-studio-workspace
cd twin-stars-studio-workspace
node --version
pnpm --version
```

若已克隆但未初始化 `.design-rules`，执行 `git submodule update --init --recursive`。不要复制其他电脑或操作系统的 `node_modules`。

## 普通构建

在含 `package.json` 的目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

`pnpm build` 执行 TypeScript 检查并生成 Vite 生产输出 `dist/`。需要本机界面开发时执行 `pnpm dev`；需要桌面开发时执行 `pnpm desktop:dev`。模型服务凭据由使用者自行配置，源码不预置可用密钥。

2026-12-03：使用 Node.js 24.22.3、pnpm 11.25.0，在独立副本安装锁定依赖后，41 个测试文件、396 项测试全部通过；TypeScript 检查与 Vite 生产构建通过。构建保留大文件分块提示，本次未重新执行桌面打包或真实 API 验收。

## Office 资源与桌面打包

Git 源码树不包含被忽略的 LibreOffice 二进制运行资源，也不包含已安装的依赖。需要 Office 文档读取和完整桌面包时，优先使用已校验的 [0.1.86 脱敏完整工程](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/source-handoff-v0.1.86-45982373801-1)，并按随包构建说明及 `SHA256SUMS.txt` 验证文件。

若自行补齐本快照所需的 Office 运行资源，请参照 [0.1.86 运行资源说明](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/main/docs/building-v0.1.86.md)，再运行本机打包命令。不能把完整工程的 0.1.86 验收结果视为这份快照的打包验收。

## 历史维护工具

`scripts/` 中的 `prepare-*-local.cjs`、`install-*-local.cjs`、`update-*-local.cjs`、本机诊断及真实 API 验收工具保留了当时的安装路径、基线校验和用途。其中部分会读取应用配置、替换本机安装文件或发出外部请求；它们不是默认构建步骤，不能批量执行。

`scripts/research-harness/` 仅保存历史 README，没有其中所述的完整实现。设计原型可用于阅读和继续修改，但引用验收截图的页面可能出现缺图，因为截图不在源码快照范围内。

源码上传、本机构建和测试不触发客户端发布。项目维持 `UNLICENSED`，第三方组件按各自许可证使用。