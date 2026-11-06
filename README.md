# Twin Stars Studio

Windows 双模式设计软件，提供浏览器预览和独立 Electron 桌面安装包。当前已有项目总管、真实模型接口、资料解析及固定版本 Max 控制流程。最新执行架构、能力边界与自检记录见 [Agent 执行底座 M0/M1](docs/agent-foundation.md)、[Agent 工作流 M2/M3](docs/agent-workflow.md)、[Agent 执行隔离与记忆 M4/M5](docs/agent-operations.md) 和 [套图流程验收记录](docs/workflow-parity.md)。

## Windows 安装测试版

安装包：`release/Twin-Stars-Studio-0.1.0-test-x64-Setup.exe`。安装后不需要 Node.js 或预览服务；项目保存在独立的本机资料目录。网页项目通过导出、导入备份迁移。安装与测试说明见 [Windows 测试版](docs/windows-test-build.md)。

开发构建命令：`pnpm desktop:dist`。

## GitHub 与自动更新

源码保存在私有仓库 [twin-stars-studio](https://github.com/ThereisnoholidayonFriday/twin-stars-studio)，安装包发布到公开的 [Releases](https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/latest)。日常推送 `main` 不发布；仅在用户明确要求发布后，按版本约定执行 `pnpm release:push --confirm`。安装版由用户选择暂不更新或立即更新，安装前保存并备份项目。配置和能力边界见 [发布说明](docs/github-releases.md)。

## 启动

需要 Node.js 22+ 和 pnpm。

```powershell
pnpm install
pnpm dev
```

打开 http://127.0.0.1:5173 。安装依赖后也可运行 `start-studio.ps1`。服务仅监听本机地址。保持终端运行；`Ctrl+C` 停止服务。

```powershell
pnpm build
pnpm test
pnpm preview
```

## 当前功能

以下清单保留早期原型的功能沿革，涉及“P0 / 演示 / 后续接入”的描述不能用于判断当前执行器能力；请以开头链接的最新架构及验收记录为准。

- 项目首页：快速出图、套图设计、精细制作入口；搜索、网格/列表、项目导入导出。
- 设计工作台：多角色聊天演示，图需和文档附件、五项项目设置、研究/三方向/样图/批量制作/审核演示，失败重试、预算和版本。
- 无限画布：中性深灰点阵背景、柔和曲线连接、双击空白创建节点、拖动缩放、图片分组、撤销重做、图片上传、尺寸解析、主参考选择、依赖失效标记。演示输出为真实尺寸 PNG，明确标识非 AI 成图。
- 图片组：Shift 多选图片后“创建组”，或先创建空组再拖入图片。组右侧“全部图片”输出口以一条曲线向下游传递整组图片；折叠不会丢失输入。Auto 优先使用提示词中的尺寸比例，否则使用实际输入顺序中的第一张参考图比例，并结合所选分辨率；主参考标记不改变此顺序。
- 连线操作：拖动节点端口进行连接；双击曲线断开连接，Ctrl+Z 恢复。端口采用 14px 可见圆点与 26px 鼠标热区，连线热区为 20px。断线仅将下游成图标为历史，保留原图。
- 多角度：选中图片后点击“多角度”，选择主体或摄像头，拖动预览或修改旋转、倾斜、缩放。确认后保存为关联节点，点击节点内参考图可重新编辑；工作台图片也可进入此面板。
- 图片编辑：Konva 可编辑文字/图片图层、变换、对齐、层级、显隐、遮罩、居中比例裁切、PNG 导出。保存为新版本，原版本保留。
- 快速详情：TXT 读取/粘贴、示例图需、逐图编辑确认、批量结果回画布。
- 设置：模型、身份头像/昵称/语气、API/MCP 配置；微信通过 Hermes Agent 进行真实服务检测、认证、通道配置与诊断，团队及更新仍为演示。部署与接口说明见 [Hermes 微信连接](docs/hermes-weixin.md)。
- 工作台和画布各自管理项目，切换模式恢复各自的最近项目。“新建画布副本 / 新建工作台副本”复制素材、图需和品牌文档，创建独立项目；原项目及历史保留，确认与执行状态重新开始。
- 品牌规范支持上传原始文档，分别补充字体、排版、图标、色彩和其他要求。素材库与资料区可从本地文件或文件夹导入，原文件以 Blob 保存到本机资料库。
- 资料与需求区支持记录本地电脑路径。浏览器首次读取目录需要“选择文件夹”授权；支持时记住目录句柄供重新读取，手工路径本身不授予读盘权限。Windows 直接路径读取仍属于 P1 桌面接入。
- 图片节点只展示图片。底部创作框提供提示词、主参考、图片与附件导入、模型、尺寸、分辨率、数量和语种；选中功能节点可编辑其专属参数。
- 画布共 25 种操作，分为生成创意、提示词、修复编辑、图片工具、排版拆分、成套工作流。支持图片收集、图片筛选、文本拼接和本地批量处理；可按依赖运行所选流程、停止任务并查看运行记录。
- 裁剪、旋转、网格切分、重采样、插值放大、透明或纯色扩图实际在本机处理像素。AI 抠图、AI 打光、智能分层等保存专属参数并显示“未调用模型”，不冒充已完成的 AI 图片。
- Ctrl＋左拖框选，Shift 点击或 Ctrl＋Shift 框选追加/取消；空格或中键平移。拖线到空白弹出兼容节点菜单，选择后同时创建并连接；拖到整张目标卡片即可连接。双击曲线断开，支持撤销。
- 工作台以项目对话为主，资料与流程面板按需展开。`@` 可搜索并选择身份或自定义模型；项目可添加多个参与模型，分别请求真实文本模型并显示回复或失败原因，支持停止等待；当前仅发送对话文字。
- 研究面板支持竞品店铺链接、参考图上传和本机路径记录。链接可加入项目研究对话；P0 不执行联网分析。
- 三个视觉方案支持独立选择及全选。样图、风格确认和任务按“方案 → 套图 → 单张图片”管理；同一方案可新建多套图，按方案筛选，分别暂停、继续及重试。
- 样图可选择、上传、编辑和前后对比。编辑保留原版本，只撤销受影响套图的风格确认。进入画布创建独立项目；“返回来源工作台”打开来源面板，“回传工作台副本”创建独立的工作台项目。
- IN 和 OUT 端口均支持拖到空白创建兼容节点；节点内直接选择模型、比例、分辨率与数量。Auto 按“提示词尺寸比例 → 第一张参考图比例 → 模型决定画幅”解析，结合所选 1K / 2K / 4K；比例分辨率默认 2K。

## 数据与演示边界

项目及本地导入图片存储在当前浏览器的 IndexedDB 中；文档原文件保存到独立的本机资料库。清除浏览器数据会删除这些本地副本。项目 JSON 备份包含图片、画布、图层、消息、任务、规范说明和可读取文本；PDF、Word 等二进制附件不嵌入 JSON，界面及导出记录提示重新添加，原文件可单独下载保存。内置示例图随应用提供。导入会校验结构及图片地址，不复用外部文件的本机存储绑定。

模型列表、模型连接测试和工作台文本对话已接入真实 API；图像测试会实际生成 1 张图片，可能产生费用。工具/API/MCP 连接器仍为演示，不自动发送微信或钉钉消息。模型接口与能力边界见 [模型 API](docs/model-api.md)。Hermes 微信接入的检测和配置按钮会向用户填写的服务地址发送真实请求。模型 API 密钥在本次软件会话内存中保留，切换页面可用，刷新或退出后清除；微信令牌仅暂存在当前设置页面会话。不写入项目、IndexedDB 或日志。微信直接控制本机项目的任务桥接尚未实现。

TXT/Markdown 可直接读取；PDF、Word、Excel、XMind 在本阶段登记为附件，界面不声称已解析内容。复杂文档理解、真实独立审核和 Photoshop 验证属于后续实现。

所有演示生成/审核都带标签。完整工作台的演示图片可能沿用示例原图，实际像素和请求目标分开显示。画布演示合成按目标像素生成预览，最长边上限 4096；此限制只作用于原型内存使用，不代表未来模型限制。

多角度目前是平面参考变换与参数预览，节点运行仍为演示，不会生成产品背面或真实新机位。真实视角编辑需在 P1 接入具备相应能力的模型。

## 结构

- `src/App.tsx`：应用壳、项目导航、素材与品牌、编辑版本回传。
- `src/components/`：工作台、画布、编辑器、设置、快速详情。
- `src/types.ts`：可迁移到桌面运行层的领域数据接口。
- `src/storage.ts`：IndexedDB 存储适配，后续可替换为桌面 SQLite/文件库。
- `src/imageSizing.ts`：工作台、画布和详情策划共用的 Auto 尺寸规则；`src/utils.ts`：导入校验、任务恢复、导出。

Electron 和基础模型请求层已接入；后续 P1 接入完整图像工作流与固定版本 Max 状态机；P2 接入团队服务与签名更新；P3 接入官方通道及经验证的连接器、PSD/PSB。此仓库不会把原型模拟状态当作上述功能已完成。

## 验证

Hermes 微信接入完成后，100 项测试与生产构建通过。浏览器在独立工作区实测了无服务时的失败反馈、API/Dashboard 独立认证、配置提交、通道诊断与停用、刷新状态，以及切换页面后令牌清除。成功链路使用明确标记的本机合约假服务；未部署真实 Hermes，也未登录微信或发送消息。

单元测试覆盖 Auto 优先级、冲突和范围、项目导入嵌套校验与外链拦截、恢复任务状态、多角度参数范围、图片组递归输入与去重、下游失效和组坐标。

最新验证：113 项测试通过，并完成生产构建。画布新增的图编辑、流程模板、本地调色和节点结果传递见 [无限画布优化记录](docs/canvas-upgrade.md)。新增覆盖方案多选、套图任务隔离、单套暂停、图片版本失效、转换后的套图归属、项目导入校验、提及匹配和多模型路由。浏览器验证了 IN 拖线菜单及自动连接、单一 Auto 选项、样图编辑与前后对比、项目成员模型及套图队列。此前已验证旋转后的 2103×1400 图片、2×2 拆分后的四张 PNG、整卡连接、双击断线、品牌文件导入与刷新恢复。品牌文件刷新后重新下载，SHA-256 与导入原文件一致。测试均使用独立 QA 工作区。

`http://127.0.0.1:5173/qa.html` 提供 1366×768 / 1920×1080 固定视口。`?qa=1` 和 `?qa=validation` 各使用独立 IndexedDB，测试不覆盖正常工作区。测试工作区可以安全创建演示项目和修改示例素材。

## 应用图标

图标沿用用户提供的蓝色双星图案，通过内置 ImageGen 编辑移除整枚 PRO 徽标，保留透明外边缘。文件为 `public/images/twin-stars-icon.png` 和多尺寸 Windows 格式 `public/twin-stars.ico`；已用于应用侧栏及浏览器图标。

使用的编辑提示词：

> Edit target: supplied Twin Stars app icon. Make one precise edit: remove the entire white rounded PRO badge and all PRO lettering in the lower-right corner, reconstruct the original continuous deep blue glossy icon surface beneath it. Preserve the square rounded icon silhouette, blue-violet colors, curved sculpted surface, and both large pearly four-point stars with their exact placement and proportions. No new symbols, letters, captions, badges or watermark. Output the complete app icon as a square high-quality PNG with genuinely transparent alpha outside the rounded-square silhouette; do not reproduce the checkerboard background as pixels. Keep a small transparent margin, suitable for a Windows application icon.

示例摄影来自 Unsplash：

- 椅子：https://images.unsplash.com/photo-1567538096630-e0c55bd6374c
- 室内：https://images.unsplash.com/photo-1616486338812-3dadae4b4ace

仅用于原型展示，不代表产品身份和实际生成质量。

### 项目资料提取

项目资料窗口支持“提取到项目”和“提取全部资料到项目”。文档保留原文件与完整解析正文，图片进入项目素材并保留文件夹、相对路径和版本来源；品牌规范进入品牌文档，参考素材文档进入研究资料。总管启动和重新读取前自动提取，重复执行跳过未变化文件，失败文件可重试，不支持的格式明确提示。关联目录仍存在时，总管按目录版本读取，避免对导入副本重复调用模型；解除关联后保留已导入资料。提取本身在本机完成，不调用付费模型。
