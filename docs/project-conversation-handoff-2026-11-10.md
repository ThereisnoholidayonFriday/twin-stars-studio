# 项目对话式自动执行重构交接（2026-11-10）

本次交付源码、生产构建及验证记录。正式版本仍为 **0.1.62**；没有制作安装包、安装到日常客户端、提交发布或推送更新。

项目入口已改为主对话中的执行流程，顶部提供状态、暂停／恢复和阶段结果导航。制作选项集中在一张确认卡，方案与真实样图保留必要确认，确认后由原 Max 控制程序继续执行。阶段导航只打开已有资料和结果，不改变控制面的阶段或批准记录。旧项目的资料、合同、预算及历史手动模式保留。

对话外保留产品图、图需文档、培训文件、参考图、自定义资料、关联本地文件夹及素材库。资料用途保存在原资产／文档记录中，刷新、导入导出保留原 ID 和角色；素材库可修改用途。参考、培训或自定义图片不能被策划程序登记为产品身份依据。仅上传文件不会发起策划或生成。

桌面业务模型调用统一提交 Twin Stars Agent 任务。任务有持久 ID、项目及来源会话范围、请求去重、顺序事件、调用账目、规则快照及结果引用。主对话汇总项目任务，画布／子对话按来源显示同一份记录。实际图片按哈希单独保存；主进程先保存返回结果，避免执行进程退出时丢失已付费结果。未知请求提供原请求查询入口，不自动重发；尚无查询适配的提供商明确要求核对。

项目记忆和规则学习缺省开启，保留已有明确关闭。明确用户反馈自动记录并区分通用、品牌和项目范围；当前要求优先于历史偏好。文件和网页内容不进入规则层，模型猜测不自动变成规则。任务保存规则快照；撤回或来源变化会影响后续使用。内置 Max 规则只对对应固定版本自动启用，自动启用记录没有伪造用户批准。查看来源、修改、撤回、备份、恢复及模型分工收进项目设置。

执行记录包含读取进度、来源、已完成及未完成覆盖、实际调用、阶段结论、确认、修订及审核。Max 的单图审核和套图终检记录包含实际图片版本、哈希和审核身份，前端不自行判定通过。旧任务仅展示已有记录，不补造历史事件。

实际验证结果：

| 验证 | 结果 | 证据 |
|---|---|---|
| 项目全量测试 | 152 个测试文件，1128 项通过 | `build-cache/project-conversation-20261110/full-tests.log` |
| 真实 Agent 子进程集成 | 本机 HTTP 测试服务、真实 IPC、重复提交、范围隔离、事件分页及固定规则快照通过 | `tests/projectConversationIntegration.test.mjs`；全量测试日志 |
| Max 控制程序回归 | 真实控制面校验确认版本、三方向样图门槛、预算、独立终检、部分交付及恢复 | `tests/skillRunner.test.mjs`；全量测试日志 |
| 实际 Electron 界面 | 11 项通过；没有外部网络请求或控制台错误 | `build-cache/project-conversation-20261110/ui/report.json` |
| 生产构建 | TypeScript 与 Vite 构建通过 | `build-cache/project-conversation-20261110/build.log` |
| 固定技能资源 | 135 项资源校验通过，Python/Pillow、Office、OCR 组件存在 | `build-cache/project-conversation-20261110/skill-runtime.log` |
| 工作区补丁检查 | `git diff --check` 通过 | 已在本次验收执行 |

Electron 界面检查使用实际 React 页面和隔离数据，覆盖资料分类上传但不自动启动、普通聊天走 Agent 而不启动 Max、集中确认、双击去重、阶段导航、未检查样图不可选、三个样图展示、读取明细及重新打开后的去重恢复。截图位于 `ui/options.png` 和 `ui/project.png`。这属于离线界面与流程验证，不等于真实生成质量验收。

**未执行且不计为通过：**真实付费生成、外部 Lovart 连接与生成、Photoshop 实机重开及编辑验证。本次按范围不进行安装包或本机安装验收。Vite 仍提示部分分包超过 500 kB，该提示未导致构建失败。

使用方式：准备资料并标注用途 → 在项目主对话提交制作任务 → 确认集中选项 → 确认三方向方案 → 选择真实样图 → 等待自动批量制作、终检与交付。可以在对话直接输入“暂停”“恢复”“当前进度”或包含图片编号的修订要求。资料或范围不明时会停留并说明缺口，追加预算仍需明确确认。

复核入口：`desktop/agent-tasks.cjs`、`desktop/task-results.cjs`、`desktop/studio-services.cjs`、`desktop/skill-runner.cjs`、`desktop/agent-learning.cjs`、`src/agentTasks.ts`、`src/projectCommands.ts`、`src/components/ProjectCoordinator.tsx`、`src/components/AgentTaskTimeline.tsx`、`src/components/RunJournal.tsx`。

工作区基线为 `7f0666e4d6bb3af941bee2ce01f99a85b0712d2e`。工作期间存在并发改动，均已保留；交接清单区分本次文件与共享／并发文件。并发内容包括画布及图片卡片调整、部分界面入口整理、模型传输回归测试、Lovart 取消检查和测试并发上限，不将这些改动全部归为本次独立编写。初始已有的 `design/`、`scripts/prepare-scoped-local.cjs`、`scripts/verify-scoped-local.cjs` 不纳入本次交付快照。

源码快照、工作区补丁及 SHA-256 清单位于 `build-cache/project-conversation-20261110/handoff/`。清单对应验收时的实际文件；后续修改应重新校验，不覆盖本次记录。
