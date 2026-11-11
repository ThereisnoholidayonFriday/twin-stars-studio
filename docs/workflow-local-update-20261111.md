# 流程性能优化：本机安装记录

用户授权：“更新到本地，后台运行”。2026-11-11 13:36:11（UTC+8）安装完成；13:37:25 启动，13:38:16 确认后台进程正常响应、无可见主窗口。没有公开发布、推送版本或修改正式版本号。

- 安装位置：`E:\Twin Stars studio\Twin Stars Studio.exe`。
- 正式版本：`0.1.63`；本地构建：`ios-interface-20261111-r1+workflow-opt-r1`。
- 仅覆盖 18 个性能优化后台模块。其余 14,021 个包内文件逐字节一致，包含 30 个现有界面文件和 4,349 个 unpacked 依赖；可执行文件不变。
- 安装后 app.asar SHA-256：`063fc94697195ad9e8cd54e932a84a75a9b3b8abd87bc4be49f1eceec5b4d039`。

## 保存、备份和恢复

13:33:32 使用客户端 Ctrl+S，实际界面确认“项目已保存到本机”；安装前 Agent、资料、Skill 任务没有运行或排队任务。使用正常 `--quit` 退出，没有强制结束进程。

完整资料及旧 app.asar 备份位于 `build-cache/skills-settings-backup-20261111-133431`。原资料、备份、程序替换后的资料三方逐文件哈希一致，共 7,361 个文件。安装后才启动正常客户端。

首次启动执行既有任务输入迁移：3 个任务状态 JSON 合计从 382,002,197 字节降为 6,327 字节；原始输入保存在单独的内容寻址文件中，不是删除资料。运行恢复报告 `recovered: []`、`issues: []`，没有自动执行原有暂停或受阻任务。启动后的调用账本与备份逐文件一致，本次安装验证没有新增模型调用。

## 验收证据

- 改动全量回归：160 个文件、1,170 项测试通过；TypeScript/Vite 构建通过。详见 `docs/workflow-latency-review-20261111.md`。
- `scripts/prepare-workflow-local.cjs` 将 18 个模块的哈希、原安装包哈希与测试日志哈希绑定，校验未改动的后台源码与通过测试的工作区一致（仅允许 CRLF/LF 差异），保留当前已安装界面。
- 候选程序与实际安装程序均各完成两次隔离 profile 桌面自检；重启后的模拟凭据恢复、资料读取、IndexedDB、桌面桥接均通过，错误列表为空。
- 后台启动通过 `Start-Process -WindowStyle Hidden`；实际进程 PID 44656 正常响应，主窗口不可见。没有开启开机自启或定时任务。
- `build-cache/workflow-local-20261111-r1/` 保存 `freeze.json`、`source.json`、`package-check.json`、`candidate-check/report.json`、`save-before-install.json`、`task-check.json`、`installation-report.json`、`installed-check/report.json`、`launch-report.json`、`background-check.json`。

真实服务商的识别质量与全流程耗时仍需另行授权付费试点；这次没有运行真实户外伞生图试点。现有模型并发设置未提高。详细变更只留在私有记录，公开发布说明未改动。
