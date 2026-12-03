# GitHub 上传与版本分发

- 私有源码：`ThereisnoholidayonFriday/twin-stars-studio`
- 公开安装包：`ThereisnoholidayonFriday/twin-stars-studio-releases`
- 用户下载：[最新版本](https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/latest)

## 推送即可发布

推送私有源码仓库的 `main` 后，Windows Actions 执行锁定依赖安装、单元测试、生产打包和打包程序自检。全部通过才向公开仓库发布安装程序、blockmap、latest.yml 和 SHA-256。源码不会被复制到公开仓库。

CI 将 `package.json` 的补丁号加上当前工作流运行序号作为发布版本。本次将基准版本提高到 0.1.27，确保发布版本高于已经本机安装的 0.1.27；例如第 4 次运行生成 0.1.31。版本已发布后不会覆盖原文件；发布时先保持草稿，附件齐备再公开，避免用户收到不完整更新。

每次发布前更新 `docs/release-notes.md`。打包器将其写入 `latest.yml`，发布脚本将同一份内容写入 GitHub Release，软件内和版本页面使用一致的更新说明。经过自检的安装包和更新文件也保留为 Actions 的 `windows-release` artifact，便于发布凭据故障时检查和恢复。

## 一次性发布权限

GitHub 的默认 `GITHUB_TOKEN` 只属于源码仓库，不能写入另一个公开仓库。需要配置一次：

1. 在 GitHub 创建 fine-grained personal access token，Repository access 仅选择 `twin-stars-studio-releases`，Repository permissions 中 `Contents` 设置为 Read and write，设定适合自己的有效期。
2. 打开私有源码仓库 → Settings → Secrets and variables → Actions → New repository secret。
3. 名称填写 `RELEASE_TOKEN`，值填写上面的令牌。不要把令牌放进代码、聊天、安装包或公开仓库。
4. 令牌到期后替换同名 secret；无需给已安装用户分发新凭据。

令牌只在最后一个发布步骤的环境中使用。最终用户检查、下载更新不需要账号或令牌。

## 软件更新

设置与连接 → 版本与更新提供真实的检查、下载、进度和重启安装。默认启动 6 秒后检查，持续运行时每 4 小时再检查；可以关闭自动检查或手动检查。新版本提示在工作台和画布中均可见。

更新不会在退出时偷偷安装。用户点击重启安装后，先把最新项目状态保存到 IndexedDB，再写入 `update-backup` 恢复点；备份失败不会继续重启。Electron updater 使用公开 Releases 下载并校验文件哈希。本测试版没有 Windows 代码签名证书，因此不声称完成发布者签名验证。

原始 0.1.0 安装包没有更新模块，需手动安装一次 0.1.1 或更新版本，之后才可在软件内接收更新。应用 ID、安装标识和本机资料目录保持一致。
