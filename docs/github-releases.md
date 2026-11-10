# GitHub 上传与版本分发

- 私有源码：`ThereisnoholidayonFriday/twin-stars-studio`
- 公开安装包：`ThereisnoholidayonFriday/twin-stars-studio-releases`
- 用户下载：[最新版本](https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/latest)

## 明确推送版本更新才发布

日常提交、推送 `main`、本机打包均不发布。只有用户明确说“推送版本更新”后，维护者才执行下面的发布步骤；“修改功能”“设置更新机制”不代表立即发布。

1. 将 `package.json` 的版本号提升到高于公开最新版本以及已分发本机版本的正式版本号（例如 `0.1.45`，以实际最新版本为准）。不再用工作流运行序号计算版本。
2. 详细新增、改进、修复和验收证据写入私有内部记录。公开 `docs/release-notes.md` 固定为“本次更新：”及下一行“- 解决了一些已知问题。”；GitHub Release 与客户端弹窗使用同一文案，不列具体改动。
3. 审核并提交待发布代码、版本号和说明到 `main`，运行测试。确保工作区干净。
4. 用户明确要求推送后，执行 `pnpm release:push --confirm`。脚本检查仓库、版本及说明，创建对应 `v版本号` 标签，并原子推送源码与标签到 GitHub。
5. Windows Actions 自动测试、打包、自检，再发布联网/离线安装程序、联网下载清单、blockmap、latest.yml 和 SHA-256。查看 Actions 确认成功；源码不会复制到公开仓库。

也可在 GitHub Actions 的 **Windows release → Run workflow** 选择已审核的分支/标签并勾选明确发布确认。标签版本必须等于 `package.json`；已有正式 Release 不覆盖；旧版本不能取代最新版本。失败时先核对 Actions 和标签，可重跑失败工作流，不要强推或重复创建标签。

发布脚本先校验 `latest.yml` 的版本、完整安装包名、大小、SHA-512 和更新说明，以及 `online-installer.json` 中的固定版本下载地址、两份安装器哈希和联网安装器 ≤50 MB，再将附件上传至草稿 Release，全部成功才公开。缺少说明或清单不一致时拒绝发布。

每次发布前更新 `docs/release-notes.md`。打包器将其写入 `latest.yml`，发布脚本在 GitHub Release 的安装入口说明下写入同一份更新内容，软件内和版本页面使用一致的更新说明。经过自检的安装包和更新文件会尝试保留为 Actions 的 `windows-release` artifact，便于检查和恢复；Actions 附件存储是次级备份，额度不足不再阻断公开 Release。测试、打包、包内容及运行库校验仍是必须通过的发布门槛。

如旧工作流在全部校验通过后仅因 artifact 存储额度失败，可使用同一发布标签对应、已完成全部本机校验的安装包运行 `scripts/publish-release.mjs` 恢复发布；必须再次核对版本、更新说明、包内文件、安装包哈希及安装验证记录。仅在已获明确发布授权时，在进程环境设置 `RELEASE_APPROVED=true` 和 `GH_TOKEN`。不要打印或落盘凭据，不覆盖已公开版本，也不改写原发布标签。

## 一次性发布权限

GitHub 的默认 `GITHUB_TOKEN` 只属于源码仓库，不能写入另一个公开仓库。需要配置一次：

1. 在 GitHub 创建 fine-grained personal access token，Repository access 仅选择 `twin-stars-studio-releases`，Repository permissions 中 `Contents` 设置为 Read and write，设定适合自己的有效期。
2. 打开私有源码仓库 → Settings → Secrets and variables → Actions → New repository secret。
3. 名称填写 `RELEASE_TOKEN`，值填写上面的令牌。不要把令牌放进代码、聊天、安装包或公开仓库。
4. 令牌到期后替换同名 secret；无需给已安装用户分发新凭据。

令牌只在最后一个发布步骤的环境中使用。最终用户检查、下载更新不需要账号或令牌。

## 完整构建资源

Python/Pillow、LibreOffice 与 OCR 数据打包在私有源码仓库的 `studio-runtime-v1` Release 中，原始许可证随资源保留。`scripts/runtime-bundle.json` 固定附件大小和 SHA-256；CI 使用源码仓库的只读 token 下载，验证后解压，避免将大型运行库提交到 Git 历史。离线语义模型按 `desktop/semantic-model.json` 固定的版本和校验值准备。

发布前会同时验证打包文件与源码一致、桌面主流程、OCR、Office/PDF 转换以及内置 Skill 的运行能力；缺失资源或验证失败不会公开版本。

## 软件更新

正式桌面版默认启动 6 秒后检查，持续运行时每 15 分钟检查；可关闭自动检查或在“设置与连接 → 版本与更新”手动检查。软件关闭、离线或关闭自动检查时不会实时收到提示；旧版仍按旧版的检查周期执行。

发现新版后，在工作台和画布上方弹出版本号和本次更新内容，并提供 **暂不更新 / 立即更新**。暂不更新后，本次运行不再重复弹出同一版本，可随时从设置页更新；重启软件或出现更高版本后会再次提示。立即更新后显示下载进度，完成后保存并备份项目，再重启安装。下载期间选择暂不更新会取消本次自动重启意愿（已开始的下载可继续缓存）。下载、备份或安装失败时保留应用并显示错误，可重试。

更新不会在退出时偷偷安装。用户点击重启安装后，先把最新项目状态保存到 IndexedDB，再写入 `update-backup` 恢复点；备份失败不会继续重启。Electron updater 使用公开 Releases 下载并校验文件哈希。本测试版没有 Windows 代码签名证书，因此不声称完成发布者签名验证。

原始 0.1.0 安装包没有更新模块，需手动安装一次 0.1.1 或更新版本，之后才可在软件内接收更新。应用 ID、安装标识和本机资料目录保持一致。

已有更新模块的旧客户端可收到首个新版，但升级前仍显示旧提示界面；新弹窗和 15 分钟检查周期在安装此改动后生效。独立 Beta 安装版仍与正式版隔离，不跨渠道更新。

实现依据：[GitHub Actions 触发事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)、[electron-builder v26 自动更新](https://www.electron.build/v26/docs/features/auto-update/)。

## 联网安装入口

`pnpm desktop:dist` 生成完整包后，运行 `pnpm desktop:online` 创建小型联网安装器。CI 自动完成两步，并运行真实下载及失败拦截沙盒。联网入口固定到同版本完整安装包，先下载、SHA-512 校验后才启动安装，不提前卸载旧版。原客户端 `latest.yml` 继续指向完整包；不改变版本确认弹窗。详见[联网安装构建及验收](online-installer.md)。
