# Apilio Banana 图片适配

依据 2026-11-04 核对的 Apilio 官方页面：
- https://api.apilio.ai/models/gemini-nano-banana-2.1-4k
- https://api.apilio.ai/models （同列 base、-2k、-4k 三个 Banana 2.1 ID）
- https://gpt-best.apifox.cn/api-420361512
- https://gpt-best.apifox.cn/api-420646217
- https://gpt-best.apifox.cn/api-420361517

OpenAI 兼容协议、api.apilio.ai 主机及 Banana/Gemini 图片模型默认启用适配，也可在图片服务适配中明确选择 Apilio。
额度错误优先按服务商错误码识别：即使 HTTP 状态为 403，`insufficient_user_quota` 也显示账户额度不足，`insufficient_token_quota` 显示密钥额度不足；保留脱敏诊断且不自动重提。真正的权限拒绝仍显示权限提示。
发送一次 JSON POST /v1/images/generations?async=true：model、prompt、aspect_ratio、image_size、response_format=b64_json；有参考图时加入 image 数组，按原顺序传入已验证的 base64 图片。
不向该接口发送通用像素 size、multipart image[] 或多图 n。
Banana 2.1 的三种清晰度分别使用 gemini-nano-banana-2.1、gemini-nano-banana-2.1-2k、gemini-nano-banana-2.1-4k，不覆盖保存的成员配置。其他模型 ID 不自动改写。原生 Gemini 协议保留原有调用方式。

异步协议依据 https://gpt-best.apifox.cn/api-356258955 与 https://gpt-best.apifox.cn/api-356258956（2026-11-04 核对）：提交返回 task_id，之后仅 GET 同源 /v1/images/tasks/{task_id}，每 2 秒查询一次，不限制总等待时长。IN_PROGRESS 更新实际进度；SUCCESS 解析 data.data.data 图片数组；FAILURE 显示失败并保留任务编号。网络错误、取消、未知状态或编号不匹配停止查询，不重复 POST，不猜测结果地址。如果平台直接返回标准图片数组，也可正常接收。

兼容原始 Base64、data URI 和图片 URL，按照字节识别 PNG/JPEG/WebP 类型。成功 HTTP 中的业务错误、空结果和返回结构也保存脱敏摘要，区分平台 HTTP 状态和本地解析失败；不保存图片内容、完整提示词或密钥。失败不会自动重提。现有 0.1.34 失败记录没有保存响应体，无法据此确认那一次的具体返回内容或恢复任务编号。
本地测试覆盖 21:9 / 2K / 三张参考图、三个分辨率版本、纯文字生图、响应解析、错误分类及不影响其他协议。未使用用户密钥执行付费生图；具体账户权限和服务商在线结果仍需真实请求确认。
