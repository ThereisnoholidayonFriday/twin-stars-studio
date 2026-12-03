# Twin Stars Studio — 历史开发源码 0.1.27

这是 2026-12-03 整理公开的历史开发工作区快照，package.json 保留 0.1.27。原工作区基于提交 acdc348f0f30d07b561408338f91e6d8e44c5234，并包含当时未提交的开发改动；本分支用于源码归档，不代表新的客户端发布。

当前正式源码、V0.1.86 构建说明和脱敏完整项目请查看[主仓库](https://github.com/ThereisnoholidayonFriday/twin-stars-studio)及其[源码索引](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/main/docs/source-index.md)。

## 范围

保留前端、Electron 主进程、服务端适配、测试、维护脚本、打包配置、公开应用素材、技能源码与适配器。排除第三方运行时与模型权重、依赖缓存、生成产物、Python 字节码、用户数据和凭据。技能文件保持原始字节，便于校验清单。原始使用说明保留在 [docs/original-readme.md](docs/original-readme.md)，其中部署和发布约定反映历史状态。

## 本机开发

依赖版本以 pnpm-lock.yaml 为准，包管理器版本为 pnpm@11.25.0。安装依赖后可运行 pnpm test、pnpm build、pnpm dev。语义模型与 Python 等可选资源需按原说明另行准备；本归档没有重新安装依赖、重跑测试或生成安装包，不声明此历史快照已通过当前环境验证。

历史 scripts、CI 发布与安装维护工具保留供审阅，包含本机环境假设；不要直接运行发布或安装维护脚本。归档操作不会触发客户端更新。
