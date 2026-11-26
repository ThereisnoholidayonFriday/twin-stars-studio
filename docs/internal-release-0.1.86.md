# 0.1.86 发布验收记录

继续履行用户 2026-11-26 的正式发布和仓库更新授权。最终功能以本机 `0.1.82 / inspiration-rate-limit-20261126-r1` 为基线，保留独立灵感画布、视觉制作、已有历史对话和 r12 功能，加入发布验收发现的快速切换稳定性修复。0.1.84、0.1.85 均被验收门禁拦截，未公开，原标签保留。

## 快速画布切换

0.1.85 的隔离包验收在新画布切回制作时等待超时。本机相同离屏流程能通过，说明时序与环境有关。审查发现 iframe 宿主消息监听使用被动 effect，缓存命中时初始消息可能早于监听；画布数据装载完成依赖 requestAnimationFrame，隐藏或离屏窗口的绘制调度可能推迟准备状态。改为布局阶段注册消息监听，资料装载使用定时任务而非绘制帧；图片先加载完成时，在绘图 API 建立后补注册。保存仍等待资料、图片操作及全部写入完成，不跳过保存或降低验收门禁。

新建画布验收还核对真实新增会话及 iframe 会话 ID，避免把上一画布装载期间的空状态误当成新画布。超时保留父页面、子画布与当前会话的诊断。使用说明更新为“灵感画布 / 视觉制作”独立入口，并同步限流间隔和旧对话说明；公开发行说明仍仅使用约定文本。

## 验证

- 修改后 41 个文件 / 396 项测试全部通过（27.59 秒），TypeScript 与 Vite 生产构建通过。
- 本机隐藏离屏完整验收通过 78 步，`errors: []`，真实解析 Worker，离线模型。证据：`build-cache/release-native-check/1795674931340/report.json`。
- 只验收、不发布的 GitHub 隔离流程： https://github.com/ThereisnoholidayonFriday/twin-stars-studio/actions/runs/45769134081 ，诊断分支提交 `660eed45470adcb5971e8deb4d37ceea7fda8e41`。

该 GitHub 流程已成功：干净 Windows 的真实打包程序完整通过 78 步，`errors: []`，包含此前失败的快速切换、完整六图制作、返修、导出、复用、设置及历史对话。Actions 附件备份因存储配额未保存，步骤按既有次要备份规则继续；原始报告已打印在私有任务日志中。上游字体备用 CDN 被 CSP 阻止，230 个本地字体资源均与依赖引用齐全，不放宽 CSP 或依赖外部字体下载。

正式版本高于公开 0.1.83、已分发本机 0.1.82 及失败构建标签；从干净 main 运行 `pnpm release:push --confirm`。安装仍由用户选择，保存、备份和失败停止规则保留。

## 正式发布结果

- 正式源码及标签：`d46549e9b59defa50fe164d50157fd9638195c08` / `v0.1.86`；源码保留在私有库。
- 流水线成功： https://github.com/ThereisnoholidayonFriday/twin-stars-studio/actions/runs/45769790950 。冻结依赖安装、396 项测试、正式包构建、460 文件及许可证审计、真实 Office 转换、在线安装器成功/损坏/中断处理、78 步实际程序验收全部通过，原生进程退出 0，`errors: []`。
- 正式 ASAR SHA-256：`ee2e5ea0da9bf3cc9eef04e06c9a75f1a8bde97639c0fe3e830ab948a03c2218`。
- 2026-11-26 14:51:53（北京时间）公开： https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/tag/v0.1.86 。最新发行查询确认为 v0.1.86，正式、非草稿。
- 离线安装包 408,514,274 字节，SHA-256 `adb6c810e7bf8dece8baa349ba9c824cc51d93325cd76c9ef552a7c69384fc68`；联网安装器 323,361 字节，SHA-256 `e9954a1dde18dd04c48edddf18d50f0075f85b2755369eac79b7f5fea14e2687`。
- 六个公开资产齐全。实际下载 latest.yml、online-installer.json、SHA256SUMS.txt 并核对 GitHub 计算的 SHA-256、大小、版本、安装包路径、SHA-512 和约定发行文本，全部一致。线上原始验证记录在忽略目录 `build-cache/published-0.1.86-verification.json`，原生原始报告在私有任务日志。
- 本轮发布未替换当前已安装客户端，用户可在软件中检查更新后选择安装。主工作区的既有未提交内容和用户项目均保留。

后续记录提交只补充私有验收证据，不移动发布标签、不触发新的客户端发布。
