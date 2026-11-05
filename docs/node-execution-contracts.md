# 节点执行契约（2026-11-05）

统一定义来自 `canvasOperations.ts`，输入连接由 `canvasPorts.ts` 解析。角色优先级为显式 targetHandle、旧版本保存的 AssetId 绑定、旧无类型连线顺序。先填必需角色，再填多图；不得因类型不匹配或超量静默丢图。输出取上游最新完整批次，过期结果不可继续使用。

| 操作 | 处理 | 输出 |
|---|---|---|
| render | 白模锁机位、氛围与产品分别参考，图像编辑 | 图片 |
| generate | 文生图或参考图编辑 | 图片 |
| prompt-reverse / angle-reference | 视觉模型读取实际图片 | 文本 |
| prompt-edit | 文本模型按改写方式与语言处理 | 文本 |
| repair | 原图、产品参考、选区；选区外本地保护 | 图片 |
| retouch | 材质/边缘/光影、类目、背景、幅度 | 图片 |
| compose | 产品与背景角色，位置、比例、光照 | 图片 |
| migrate | 多角度产品与逐张目标场景；可选蒙版 | 图片批次 |
| replicate | 产品与逐张版式模板，文案与视觉参考开关 | 图片批次 |
| angle | 相机/主体、旋转、俯仰、景别 | 图片 |
| layout | 素材、逐字文案、品牌规范与布局 | 图片 |
| detail | 视觉策划、验证 JSON 页数和完整提示词 | 方案文本 + 待确认生图节点 |
| relight | 主光方向、强度、柔光 | 图片 |
| cutout | 图像模型蒙版 + 原像素 alpha 提取 | 透明 PNG |
| layer-separate | 主体/语义蒙版、原像素分层、可选 OCR/背景补全 | 图片资产内可编辑图层 |
| upscale | 本地插值或 AI 细节增强再统一目标尺寸 | PNG |
| outpaint | 本地扩画布或 AI 补全外围并恢复中央原图 | PNG |
| resize / crop / rotate / color-adjust | 本地像素处理 | PNG |
| split | 本地网格切片 | 多张 PNG |
| grid | 本地多图布局、间距、适配及背景 | PNG |
| image-collect / image-select | 稳定 ID 收集/筛选，不调用模型 | 图片批次 / 图片 |
| text-join | 分隔、追加、去重，不调用模型 | 文本 |

## 能力与真实边界

模型名称不参与节点路由。现有模型协议适配器负责请求格式；操作层负责输入角色、提示词和结果校验。文本模型可通过 `createNodes` JSON 契约编排草稿，不能冒充图像模型输出。显式选择不兼容模型时拒绝执行，不静默换供应商。

生成视角和图像编辑依赖模型能力，不等同精确 3D 渲染。抠图依赖模型蒙版精度，检查比例、黑白覆盖和颜色后才转换 alpha。语义拆层最多 6 个主要对象，隐藏的 OCR 文本层需校对后显示；未开启补全时背景被遮挡区域透明，不能假称恢复原始 PSD。AI 放大是细节生成加像素重采样，不把插值标为原生超分模型。

修复蒙版白色可改、黑色保护。选区对应的原图变化须重画；不同时接受两张冲突蒙版。所有结果保留原图；参数变化时历史输出标过期。失败、取消和部分返回不会自动重试。

## 参考研究

- [Huobao 输入绑定与模型节点](https://github.com/chatfire-AI/huobao-canvas/blob/main/apps/web/src/views/canvas/composables/useCanvasModelNode.js)：多图字段聚合、显式语义绑定。
- [Daxiong 计划执行器](https://github.com/heyu1084916812/daxiong-canvas-plugins/blob/main/plugins/canvas-agent/web/canvas-plan-executor.js)：依赖来源与付费请求零自动重试。
- [Infinite Canvas 生成上下文](https://github.com/tigerowo/infinite-canvas)：区分上游文本、图片及专用参考角色。
- [OpenTV 节点端口](https://github.com/the-wayee/OpenTV/blob/main/components/canvas/nodes/node-ports.tsx)：区分源节点与处理节点的端口。
- Kawork 指定画板未能通过公开页面读取；仅依据用户提供的参考截图设计分角色接入。

本实现未复制第三方源码，沿用本项目的 React Flow、撤销、项目资产、模型桥与编辑器。

## 验证

单元测试覆盖类型、角色顺序、旧绑定、容量、上游批次、助手草稿校验、方案/OCR 结构。隔离 Electron 中验证 27 类操作及三个 AI 分支、真实 PNG 像素/alpha；真实界面验证迁移角色、选区保护、详情草稿、项目重命名与持久化。接口均为受控模拟，未使用真实 API Key 或支付调用；供应商生成质量须以实际模型返回为准。
