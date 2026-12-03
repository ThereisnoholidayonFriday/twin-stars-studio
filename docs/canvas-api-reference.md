# 项目成员、对话与画布调用重构

## 参考范围（2026-11-04）

只借鉴架构与交互方式，使用本项目独立实现；未导入第三方项目源码或依赖。

- [huobao-canvas / useRequestPipeline](https://github.com/chatfire-AI/huobao-canvas/blob/e9e6cf69960573e5d578b906f8a4bd7031ae629d/apps/web/src/composables/useRequestPipeline.js)：请求提交、流式返回、异步查询和取消分层。该项目有默认轮询次数预算；Twin Stars 保留本轮要求的无总时限等待，不复制该限制。
- [daxiong-canvas-plugins / canvas-plan-executor](https://github.com/heyu1084916812/daxiong-canvas-plugins/blob/e7729256b50382a31a7469e60e8fb678776676e4/plugins/canvas-agent/web/canvas-plan-executor.js)：显式依赖步骤、引用图片、执行来源；生成请求失败不自动重发。本次工作台的分析→生成步骤带依赖，先执行成功再交接结果。
- [infinite-canvas / protocol contract](https://github.com/tigerowo/infinite-canvas/blob/786b3b2f3803333c8a321fb80cd6fd8ae5d05319/web/src/services/api/protocols/types.ts) 与 [registry](https://github.com/tigerowo/infinite-canvas/blob/786b3b2f3803333c8a321fb80cd6fd8ae5d05319/web/src/services/api/protocols/direct-registry.ts)：厂商差异封装为协议适配。本项目继续由 server/modelBridge、evolinkImages 承担已有协议适配，不让对话或节点自行拼接口；新增共用调度与错误分类。
- [OpenTV / provider registry](https://github.com/the-wayee/OpenTV/blob/6326406f328e5aa8b28ac204fa6d059fdd2987e5/lib/ai/providers/registry.ts) 与 [node agent contract](https://github.com/the-wayee/OpenTV/blob/6326406f328e5aa8b28ac204fa6d059fdd2987e5/components/canvas/nodes/agent-contract.ts)：对话和节点使用统一能力契约，引用顺序与实际执行一致。本次统一项目成员能力检查，沿用本项目的节点快照、引用解析、受限字段修改及撤销。

## 已实现

1. 工作台输入框删除模式切换、模型下拉与调用范围；项目顶部是唯一成员配置，画布也提供相同入口。API 设置中的“加入项目”添加成员，不自动调用。
2. 明确指令在本机判断聊天/看图/生图/改图；含糊指令使用项目内对话成员判断，返回结果经固定枚举校验。没有明确出图意图时追问。默认每种任务只分配一名合适成员，@可指定项目内成员。
3. 成员边界明确：不回退到项目外模型；看图检查 vision、改图检查 edit。已有项目沿用已保存的选择（成员字段缺失时读取旧选择和节点模型）；显式空成员列表保持为空。
4. 分析→生成按顺序执行，分析输出作为参考传入生成；分析失败或手动停止不提交后续图片请求。图片仍记录实际提示词、来源成员和参考素材，保留原图。
5. 画布助手自动选择有相应能力的项目成员，保留已有“应用修改/运行”行为；不会因为打开面板或选中节点就调用模型。节点的原有专业配置和按钮保留。
6. modelRequest 统一排队，工作台、画布、自动流程和连接测试共用成员并发上限；排队可取消，完成/失败后释放名额，不自动重发。排队中的生图显示排队进度。不同成员可独立执行。
7. HTTP 错误区分认证、权限、配置、参数、上下文长度、限流、账户额度、服务商超时；只读取有限错误内容，不回显服务商响应中的密钥/提示词。单次输出长度截断与账户余额仍分别处理。
8. 延续已有请求保活、实际进度、持续计时、原项目结果保存。应用本身不设 60 秒总超时；服务商/网络可自行断开。完全退出进程后的同步请求不能恢复，也不会自动重复提交。

## 验证

使用模拟接口完成自动化测试，不消耗用户 API 额度。覆盖能力边界、语义判断、成员隔离、取消、并发队列、原图保留、依赖失败阻断；隔离 Electron 场景覆盖配置保存、对话与画布、切换窗口及超过 60 秒持续请求。详见 scripts/project-routing-smoke.cjs、scripts/api-settings-smoke.cjs、scripts/request-navigation-smoke.cjs 与对应 build-cache 报告。

此次修改覆盖现有图片和文本能力；不宣称新增视频、音频或参考项目中的全部供应商。
