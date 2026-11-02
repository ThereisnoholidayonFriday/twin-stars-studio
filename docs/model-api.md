# 模型接口与连接测试

进入「设置与连接 → 模型服务」，添加或编辑模型。填写协议、Base URL、API Key，点击「获取模型列表」，搜索并选择模型，也可以直接填写 Model ID。点击「测试模型连接」后会显示成功/失败、HTTP 状态、总耗时、测试时间及返回正文。服务返回 token 用量时显示输出量及平均 tokens/s；该平均值包含网络等待时间，并非流式解码速度。

支持 OpenAI 兼容 Chat Completions、OpenAI Responses、Claude Messages 和 Gemini 原生 generateContent。第三方中转站应按其实际协议选择，不能仅凭模型名称判断。模型列表支持 Gemini 和 Claude 的分页，去重后可搜索；列表可见不等于模型有调用权限或具备所有能力。

Base URL 可以是服务根地址（自动补 /v1，Gemini 补 /v1beta）、带版本和供应商前缀的地址，或 OpenAI/Claude 的完整标准请求地址。高级设置可以覆盖模型列表、文本和图像路径，路径相对于 Base URL，不要重复版本前缀。远程服务使用 HTTPS，本机 localhost/127.0.0.1 可使用 HTTP 和免密接口。超时可设置为 3–300 秒，输出上限为 16–32768 tokens。

图像模型使用「生成测试图片（1 张）」验证真实生成，会产生服务商费用。当前支持 OpenAI 兼容 images/generations 和 Gemini 原生内联图片，测试使用固定提示词，OpenAI 请求 1024×1024。返回图片地址或有效图片数据后展示预览。只有异步任务 ID 的响应不算生成成功，当前未接入第三方异步任务轮询、遮罩、视频和音频接口。工作台图片编辑支持 OpenAI 兼容 images/edits（multipart）与 Gemini 内联图片；不支持这些端点的中转站需要配置实际支持的协议和路径。画布及批量工作流的 AI 运行仍保持原有演示/参数记录边界。

保存后，在工作台底部选择文本模型或绑定该模型的聊天身份，发送消息即可调用真实接口；多个参与身份依次请求，支持停止等待。文本请求发送最近 20 条相关历史消息，每条历史最多 12000 字符；失败回复不作为模型历史。选择图像模型或绑定图像模型的身份后，输入框切换为图片生成提示，发送当前输入到图片接口（不附加聊天历史），返回图片会显示在当前回复并保存为项目素材，可预览及送入画布，状态为待审核。图像分类优先于同时勾选的文本/图片理解能力，避免误走聊天接口。模型返回内联图片时数据随项目保存；返回远程地址时保存该地址，其有效期由服务商决定。工作台可通过图库的「引用」、输入框的「引用项目图片」、拖放或粘贴图片，显式选择本轮发送的图片。看图对话会将图片附到当前用户消息，支持上述四种文本协议；选择「生成 / 改图」时，有引用图调用编辑接口，无引用图调用生成接口。返回结果自动成为下一轮引用图，可直接继续输入修改要求，也可移除引用开始新的图片。每次最多 16 张 PNG/JPEG/WebP，每张 8 MB、合计 128 MB；桥接请求上限 176 MB。历史对话文字继续发送，历史图片不重复发送，当前引用缩略图显示本轮实际发送范围。原图保留，修改结果另存新版本。非图片附件不自动发送。

模型配置保存在本机。API Key 只存在当前页面/软件会话的内存中，切换页面可继续使用，刷新或退出后需重新填写；不会写入项目备份、IndexedDB 或日志。密钥绑定模型配置 ID 和目标地址；删除配置或点击「清除密钥」可清除。修改配置会让旧的测试结果失效；结果仅代表当前测试，不持久化为永久在线状态。停止、关闭弹窗、离开工作台会取消等待，但上游可能仍在处理，程序不会自动重试付费请求。

浏览器开发/预览与 Electron 安装版共用 `server/modelBridge.mjs`：本地桥接负责协议、认证、有限分页、请求大小限制、超时和响应解析。桌面协议入口是 `/api/studio/model`；开发服务器只接收本机同源请求，拒绝重定向和 URL 中的凭据，错误提示不回显上游密钥。

## 参考与验证

参考用户指定项目的 [ai.rs](https://github.com/zhaozhinan0707/anan-bang-ni-tui/blob/main/desktop-app/src-tauri/src/ai.rs)（本机转发、协议分支）和 [image_service.rs](https://github.com/zhaozhinan0707/anan-bang-ni-tui/blob/main/desktop-app/src-tauri/src/image_service.rs)（独立图像路径及响应解析），按本项目 Electron/Vite 架构独立实现。参考项目的图像连接检测允许根地址返回 404；本实现必须收到预期模型正文或图片结果才判定调用成功。

协议核对：[OpenAI 模型列表](https://developers.openai.com/api/reference/resources/models/methods/list)、[Responses](https://developers.openai.com/api/reference/typescript/resources/responses/methods/create)、[图片生成](https://developers.openai.com/api/reference/resources/images/methods/generate)、[Gemini 模型列表](https://ai.google.dev/api/models)、[Claude Messages](https://platform.claude.com/docs/en/api/messages/create)。

自动测试覆盖四种文本协议、列表分页与去重、401/403/404/429/500、非 JSON、空正文、异步图片响应、图片格式、超时、密钥隔离、本机 HTTP 桥接和 Electron 协议。交互验证在独立 `?qa=model-api` 工作区和明确标记的本机假服务中进行，没有真实服务商密钥，也没有付费调用；因此不代表任何具体服务商已经实测可用。
## 本次交付验证（2026-10-29）

### 0.1.6 图片引用与对话修改

- 新增图片上传后引用、图库选择、图库拖入、剪贴板粘贴、看图/改图模式切换、引用移除与连续改图。
- 本机模拟接口验证四种视觉协议、multipart 编辑原图字节、图片格式与数量上限、远程图片读取不携带模型密钥、失败不回退生图；大于 1 MB 的图片已通过桌面协议到真实 HTTP multipart 的集成检查。
- 界面验证了上传、粘贴、图库引用与拖拽、看图请求含 1 张图片、两轮编辑依次发送原图和新结果（SHA-256 核对），浏览器错误日志为空。总计 187 项测试，未调用用户的付费服务商。
- 安装包及验证截图保存在 release/chat-image-references/。
- 图片编辑协议参考：[OpenAI 图片编辑](https://developers.openai.com/api/reference/resources/images/methods/edit)、[OpenAI 图片理解](https://developers.openai.com/api/docs/guides/images-vision)、[Gemini 图片生成与编辑](https://ai.google.dev/gemini-api/docs/image-generation)、[Claude 图片理解](https://platform.claude.com/docs/en/build-with-claude/vision)。

### 0.1.5 工作台图片调用修复

- 修复图像模型在工作台被本地直接拦截、显示失败 0 ms 的问题，工作台现在按模型分类调用图片或文本接口。
- 新增 5 项回归检查：纯图像模型路由、混合能力路由、文本历史保留、失败/空结果不伪造图片、不重试取消请求。全套 173 项测试通过，生产构建通过。
- 独立 `?qa=image-workbench-fix` 页面使用本机模拟接口验证生成回复、图片预览、项目图库和刷新后恢复；未调用用户付费接口，不代表用户服务商已实测。
- 修复版安装包与桌面启动报告位于 `release/workbench-image-fix/`。以下是此前版本交付记录。

- 167 项自动测试通过，生产构建通过。
- 独立浏览器 QA 验证：获取/选择模型、连接成功及耗时、401 错误、取消等待、配置保存、跨页状态保留、工作台真实 HTTP 回复、图像测试数据解码；浏览器错误日志为空。
- Windows 0.1.2 安装包构建成功；解包程序隔离启动退出码 0，modelBridgeAvailable、hermesBridgeAvailable 和 indexedDBAvailable 均为 true，渲染错误列表为空。
- 安装包：`release/model-api/Twin-Stars-Studio-0.1.2-test-x64-Setup.exe`，SHA-256 记录于同目录 `SHA256SUMS.txt`。界面验证截图为 `model-settings-qa.png`，桌面自检报告为 `smoke-test/report.json`。
- 本次仅生成本地安装包，没有正式安装、推送 GitHub 或发布更新。接口交互使用明确标记的本机测试服务，没有调用付费模型。

0.1.19：生图参考图上限 16 张，响应读取上限从 24 MB 提高至 2400 MB。原图缓存和保存上限同步为 2400 MB。此数值是软件的字节限制，实际可处理响应还受进程内存与 JavaScript 字符串容量影响；内存分配错误会明确提示，不再误报接口非 JSON。
