# 对话页实时进度缺失修复（私有记录）

用户在 0.1.68 更新后报告：任务执行时只显示“读取与分析资料”和暂停按钮。

## 根因

`desktop/skill-runner.cjs` 持续保存并通知 `activity.reading`、`activity.model`。`SkillRunPanel` 的事件刷新和每五秒本地状态轮询仍存在。但对话分支没有使用这些信息，也没有传递最后成功取得状态的时间；`runConversationView` 仅显示 `coverage` 和终检数量。`coverage` 尚未汇总时，整个进度区域为空。

## 修改

- 新增紧凑的 `RunLiveProgress`，在真实 `RunConversationContent` 中显示当前文件夹、已完成文件与片段数量、当前文件和模型等待状态。
- 使用真实完成片段数绘制进度条，范围明确为当前文件夹，不作为整个项目的百分比；长文字子段独立显示。
- 传入现有 `receivedAt`，超过 20 秒没有成功取得后台状态时显示最后记录，停止暗示执行正常推进。没有 worker 时显示等待后台恢复。
- 只在执行中更新等待时长；暂停、阻塞时不显示继续等待或旋转。确认和结束状态隐藏陈旧活动。
- 兼容旧记录缺少计数或时间戳，不能出现 NaN 或伪造百分比；支持减少动态效果设置。
- 预览使用生产组件与明确标记的示例资料，覆盖最终 `coverage` 为空的读取阶段。

## 验证

- `pnpm test src/components/RunLiveProgress.test.tsx src/runConversationView.test.ts`：2 文件、10 项通过。包括直接渲染真实对话组件的截图场景回归，以及扫描、汇总、断连、后台恢复、暂停、确认、结束、长文子段和旧记录。
- `pnpm build` 通过；保留已有主包体积与动态导入提示。
- 浏览器实际页面检查：读取中可见文件 12/55、片段 50/68、当前示例图需文件、进度条和等待时长。截图：`build-cache/conversation-preview/progress-verified.png`。
- 无额外 API 调用，无生产任务操作；复用原有本地进度刷新。只修改源码和本地预览，没有发布新版本或替换正在使用的安装版。

## 用户授权后的本机更新

用户随后明确要求“更新到本地”。已在 2026-11-12 12:17 完成安装；公开版本仍为 0.1.68，本机构建标识 `progress-visibility-20261112-r1`，未发布新版本。

- 安装目标：`E:\Twin Stars studio\resources\app.asar`；SHA-256：`c2383006b6771b5062ee61c1d91c7f3d8434ce1aeef66a2c767347f1aefda37e`。
- 基于已安装 0.1.68 的同一正式包，只替换前端构建和本机构建标识；14,009 个运行文件及 4,349 个解包文件保留并验证，没有后台模块变动。
- 退出前确认所有项目任务已暂停、无当前未结请求或未完成保存，并正常退出客户端。历史未知回执原样保存。
- 完整备份当前 8,927 个资料文件（约 5.5 GB），安装前后逐文件校验一致；原程序包也已备份。
- 准备包和已安装包分别完成冷／暖启动检查，四轮均通过，使用独立测试资料，无生产模型请求。
- 更新及备份证据：`build-cache/progress-visibility-local-20261112/installation-report.json`、`before-update/manifest.json`、`candidate-smoke/`、`installed-smoke/`。
