# Apilio Banana 图片适配

依据 2026-11-04 核对的 Apilio 官方页面：
- https://api.apilio.ai/models/gemini-nano-banana-2.1-4k
- https://api.apilio.ai/models （同列 base、-2k、-4k 三个 Banana 2.1 ID）
- https://gpt-best.apifox.cn/api-420361512
- https://gpt-best.apifox.cn/api-420646217
- https://gpt-best.apifox.cn/api-420361517

OpenAI 兼容协议、api.apilio.ai 主机及 Banana/Gemini 图片模型默认启用适配，也可在图片服务适配中明确选择 Apilio。
发送一次 JSON POST /v1/images/generations：model、prompt、aspect_ratio、image_size、response_format=b64_json；有参考图时加入 image 数组，按原顺序传入已验证的 base64 图片。
不向该接口发送通用像素 size、multipart image[] 或多图 n。
Banana 2.1 的三种清晰度分别使用 gemini-nano-banana-2.1、gemini-nano-banana-2.1-2k、gemini-nano-banana-2.1-4k，不覆盖保存的成员配置。其他模型 ID 不自动改写。原生 Gemini 协议保留原有调用方式。

错误正文只用于识别已知参数类型，转为软件自己的中文提示，不展示服务商回显原文。一次失败不自动重提，防止重复计费。
本地测试覆盖 21:9 / 2K / 三张参考图、三个分辨率版本、纯文字生图、响应解析、错误分类及不影响其他协议。未使用用户密钥执行付费生图；具体账户权限和服务商在线结果仍需真实请求确认。
