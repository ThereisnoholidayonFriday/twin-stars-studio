# Twin Stars Studio V0.1.86 源码交付与构建说明

## 版本与交付范围

- 应用版本：`0.1.86`。
- 原始版本标签：`v0.1.86`。
- 原始源码提交：`d46549e9b59defa50fe164d50157fd9638195c08`。
- 本次整理日期：2026-11-27（北京时间）。
- 源码及交付附件现已公开，无需登录即可访问；本说明于 2026-12-03 更新可见性和获取方式。源码交付不改变已发布客户端或更新通道。

| 文件 | 内容 |
| --- | --- |
| `Twin-Stars-Studio-v0.1.86-source.zip` | 原始标签的已跟踪文件快照；不含 Git 历史、依赖缓存或本机未提交文件。保留原始开发文档；完整脱敏工程另列。 |
| `Twin-Stars-Studio-v0.1.86-sanitized-project.zip` | 脱敏后的完整可构建工程：源码、测试、锁文件、静态资源、构建配置、用户说明、许可证，以及已校验的 LibreOffice 读取运行资源。 |
| `BUILDING-v0.1.86.md` | 原交付时的构建说明；当前公开获取方式以本页面为准。 |
| `SANITIZATION-REPORT.json` | 脱敏范围、移除数量、替换文件及扫描结果；不记录被移除的敏感值。 |
| `VALIDATION.json` | 此次干净 Windows 构建、测试、包审计及程序验收结果。 |
| `SHA256SUMS.txt` | 交付文件的 SHA-256。 |

脱敏工程是可重新安装依赖并构建的完整项目，不是离线依赖缓存包。Node.js、pnpm、`node_modules`、Electron 下载缓存、构建产物和用户项目数据不放入工程 ZIP。首次安装依赖及 Electron 需要网络；Office 运行资源已包含，无需原仓库账号下载它。

## 环境

在普通 Windows 10/11 x64 终端中构建：

- Node.js 24.x x64（与该版本 Windows CI 一致）。
- pnpm **11.25.0**（以 `package.json#packageManager` 为准）。
- PowerShell 7，命令为 `pwsh`。
- Git 仅用于克隆原始仓库或核对版本；下载脱敏 ZIP 后的常规构建不依赖 Git 历史。
- 使用可写、较短的解压目录，例如 `C:/work/twin-stars-v0.1.86`，为安装依赖及构建预留数 GB 空间。

```powershell
node --version
npm install --global pnpm@11.25.0
pnpm --version
pwsh --version
```

## 从脱敏完整项目构建

解压后在含 `package.json` 的目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm desktop:pack
node scripts/audit-file-workflow-package.cjs release/win-unpacked
node scripts/office-runtime-smoke.cjs release/win-unpacked
```

- `pnpm build` 完成 TypeScript 检查和 Vite 生产构建，输出 `dist/`。
- `pnpm desktop:pack` 输出 `release/win-unpacked/Twin Stars Studio.exe`；这是未发布的本机候选程序。
- `pnpm desktop:dist` 输出 `release/Twin-Stars-Studio-0.1.86-x64-Setup.exe` 等安装文件。
- `pnpm desktop:online` 在离线安装包生成后制作联网入口。脱敏包中的仓库账号已替换为占位符，分发前须由维护者配置自己的仓库，并另行获得发布授权。
- 上述 desktop 构建命令明确使用 `--publish never`，不会自行上传版本。

本次交付验收会在脱敏工程上安装冻结依赖、运行测试、实际打包、核对包内文件和许可证、真实转换 Office 文档，并启动打包程序执行离线验收。实际结果以随包 `VALIDATION.json` 为准，不以旧版成功记录代替本次验证。

## 开发与功能验收

```powershell
pnpm dev
# 或在完成依赖安装后运行桌面开发版
pnpm desktop:dev
# 文件工作流离线验收
pnpm workflow:smoke
```

浏览器开发地址由终端输出；默认仅监听 127.0.0.1。模型密钥在软件设置中由使用者自行填写，工程没有预置可用密钥。离线测试使用合成资料和模型，不调用付费 API。不要执行 `scripts/verify-file-workflow-live.cjs` 作为默认验收，它是显式启用真实 API 的维护工具。

Windows Electron 验收须在普通 Windows 进程中运行；受限宿主导致原生沙箱初始化失败时，应换用普通终端，不关闭 Electron 沙箱或扩大目录权限。

## 从原始源码包恢复运行资源

原始源码 ZIP 保持原样，不包含被 Git 忽略的 Office 运行资源。优先使用完整脱敏包；也可从 [公开运行资源](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/studio-runtime-v1) 下载 `studio-runtime-v1.zip`，将已校验的档案放在 `build-cache/studio-runtime-v1.zip` 后执行：

```powershell
node scripts/prepare-release-runtime.mjs
```

原档案大小为 **569261301** 字节，SHA-256 为：

`273f1950d00acd87597a9add2a6e0ef4c027ae44be2986cdc8017db209ac35ab`

仓库已经公开，手动下载上述档案无需令牌。原版本脚本的在线下载分支仍要求进程环境 `GH_TOKEN`，因此匿名构建请先将公开档案下载至上述缓存位置，再执行脚本。不要将令牌写入源码、说明、命令记录或 ZIP。脚本校验大小及哈希后仅提取 `runtime/libreoffice/`，不会引入旧 Python、OCR 或语义模型运行资源。原始第三方许可证保留。

## 脱敏规则与项目结构

- 从固定提交导出，不扫描或收集维护者电脑的应用数据目录。
- 完整保留 `src/`、`desktop/`、`server/`、`tests/`、`scripts/`、`public/` 和构建配置。
- 文档仅保留用户说明、API 设置说明、测试用合成资料、固定公开更新说明和第三方许可证；内部验收记录及 `output/` 截图不进入脱敏包。
- 原仓库账号替换为 `example-owner`，已识别的本机个人路径替换为示例路径。应用品牌及第三方作者版权信息保留。
- 不含 `.git`、`.env`、证书、密钥文件、应用用户配置、Cookie、真实项目、运行日志、`node_modules` 或构建缓存。
- 自动扫描覆盖高置信密钥格式、私钥、带凭据 URL、可疑明文凭据赋值及已识别个人身份残留；可疑项会阻断交付。第三方运行资源按固定档案哈希验证，保留原始字节及许可证。
- `HANDOFF-MANIFEST.json` 列出脱敏工程交付文件的大小和 SHA-256，并记录相对原始源码发生的脱敏变换。

脱敏不授予开源许可证。项目仍按 `UNLICENSED` 处理；应在拥有授权的范围内使用源码。

## 校验与常见问题

```powershell
Get-FileHash -Algorithm SHA256 .\Twin-Stars-Studio-v0.1.86-source.zip
Get-FileHash -Algorithm SHA256 .\Twin-Stars-Studio-v0.1.86-sanitized-project.zip
```

将结果与 `SHA256SUMS.txt` 对比。解压后的 Office 目录应包含 `resources/runtime/libreoffice/program/soffice.exe`。

- 锁文件不匹配：确认 pnpm 为 11.25.0，保持冻结安装；不要用删除锁文件替代排查。
- Electron 未下载：`desktop:pack` / `desktop:dist` 会运行其安装脚本；检查网络和磁盘。
- Office 缺失：使用完整项目包，或按上一节恢复原始运行资源。
- 原生依赖架构不匹配：在 Windows x64 上重新安装依赖，不复制其他操作系统的 `node_modules`。
- 版本发布：源码上传、打包和测试不代表获准发布客户端；原有确认、保存、备份和失败停止规则继续适用。
