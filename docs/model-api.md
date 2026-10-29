# 模型接口与连接测试

进入「设置与连接 → 模型服务」，添加或编辑模型。填写协议、Base URL、API Key，点击「获取模型列表」，搜索并选择模型，也可以直接填写 Model ID。点击「测试模型连接」后会显示成功/失败、HTTP 状态、总耗时、测试时间及返回正文。服务返回 token 用量时显示输出量及平均 tokens/s；该平均值包含网络等待时间，并非流式解码速度。

支持 OpenAI 兼容 Chat Completions、OpenAI Responses、Claude Messages 和 Gemini 原生 generateContent。第三方中转站应按其实际协议选择，不能仅凭模型名称判断。模型列表支持 Gemini 和 Claude 的分页，去重后可搜索；列表可见不等于模型有调用权限或具备所有能力。

Base URL 可以是服务根地址（自动补 /v1，Gemini 补 /v1beta）、带版本和供应商前缀的地址，或 OpenAI/Claude 的完整标准请求地址。高级设置可以覆盖模型列表、文本和图像路径，路径相对于 Base URL，不要重复版本前缀。远程服务使用 HTTPS，本机 localhost/127.0.0.1 可使用 HTTP 和免密接口。超时可设置为 3–300 秒，输出上限为 16–32768 tokens。

图像模型使用「生成测试图片（1 张）」验证真实生成，会产生服务商费用。当前支持 OpenAI 兼容 images/generations 和 Gemini 原生内联图片，测试使用固定提示词，OpenAI 请求 1024×1024。返回图片地址或有效图片数据后展示预览。只有异步任务 ID 的响应不算生成成功，当前未接入第三方异步任务轮询、图片编辑、遮罩、视频和音频接口。画布及批量工作流的 AI 运行仍保持原有演示/参数记录边界。

保存后，在工作台底部选择文本模型或绑定该模型的聊天身份，发送消息即可调用真实接口；多个参与身份依次请求，支持停止等待。当前只发送对话文字和选中身份的指令，不自动发送项目图片或附件。发送最近 20 条相关历史消息，每条历史最多 12000 字符；失败回复不作为模型历史。图片理解标签是能力登记，不代表此轮已发送图片。

模型配置保存在本机。API Key 只存在当前页面/软件会话的内存中，切换页面可继续使用，刷新或退出后需重新填写；不会写入项目备份、IndexedDB 或日志。密钥绑定模型配置 ID 和目标地址；删除配置或点击「清除密钥」可清除。修改配置会让旧的测试结果失效；结果仅代表当前测试，不持久化为永久在线状态。停止、关闭弹窗、离开工作台会取消等待，但上游可能仍在处理，程序不会自动重试付费请求。

浏览器开发/预览与 Electron 安装版共用 `server/modelBridge.mjs`：本地桥接负责协议、认证、有限分页、请求大小限制、超时和响应解析。桌面协议入口是 `/api/studio/model`；开发服务器只接收本机同源请求，拒绝重定向和 URL 中的凭据，错误提示不回显上游密钥。

## 参考与验证

参考用户指定项目的 [ai.rs](https://github.com/zhaozhinan0707/anan-bang-ni-tui/blob/main/desktop-app/src-tauri/src/ai.rs)（本机转发、协议分支）和 [image_service.rs](https://github.com/zhaozhinan0707/anan-bang-ni-tui/blob/main/desktop-app/src-tauri/src/image_service.rs)（独立图像路径及响应解析），按本项目 Electron/Vite 架构独立实现。参考项目的图像连接检测允许根地址返回 404；本实现必须收到预期模型正文或图片结果才判定调用成功。

协议核对：[OpenAI 模型列表](https://developers.openai.com/api/reference/resources/models/methods/list)、[Responses](https://developers.openai.com/api/reference/typescript/resources/responses/methods/create)、[图片生成](https://developers.openai.com/api/reference/resources/images/methods/generate)、[Gemini 模型列表](https://ai.google.dev/api/models)、[Claude Messages](https://platform.claude.com/docs/en/api/messages/create)。

自动测试覆盖四种文本协议、列表分页与去重、401/403/404/429/500、非 JSON、空正文、异步图片响应、图片格式、超时、密钥隔离、本机 HTTP 桥接和 Electron 协议。交互验证在独立 `?qa=model-api` 工作区和明确标记的本机假服务中进行，没有真实服务商密钥，也没有付费调用；因此不代表任何具体服务商已经实测可用。
## 本次交付验证（2026-10-29）

- 167 项自动测试通过，生产构建通过。
- 独立浏览器 QA 验证：获取/选择模型、连接成功及耗时、401 错误、取消等待、配置保存、跨页状态保留、工作台真实 HTTP 回复、图像测试数据解码；浏览器错误日志为空。
- Windows 0.1.2 安装包构建成功；解包程序隔离启动退出码 0，modelBridgeAvailable、hermesBridgeAvailable 和 indexedDBAvailable 均为 true，渲染错误列表为空。
- 安装包：`release/model-api/Twin-Stars-Studio-0.1.2-test-x64-Setup.exe`，SHA-256 记录于同目录 `SHA256SUMS.txt`。界面验证截图为 `model-settings-qa.png`，桌面自检报告为 `smoke-test/report.json`。
- 本次仅生成本地安装包，没有正式安装、推送 GitHub 或发布更新。接口交互使用明确标记的本机测试服务，没有调用付费模型。
