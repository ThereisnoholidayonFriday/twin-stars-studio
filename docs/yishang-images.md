# 迅客 / 易尚云图片接口

依据用户提供的易尚云 API 文档及本机脱敏日志（2026-11-04），绑定精确域名 `token.yishangcloud.cn`、`api.xunkecloud.cn` 的 Nano 和 GPT-Image 模型。不会切换请求域名、密钥或模型 ID，其他服务商保持原有适配。

- 同步：POST `/v1/images/generations`，JSON 包含 `model`、`prompt`、`image` 字符串数组、固定比例的 `aspect_ratio`、`picType: png`。没有参考图发送空数组。界面 Auto 先解析提示词尺寸/比例，否则解析第一张参考图比例，并保留所选分辨率；只有两者都没有时才在传输层使用 Auto、省略比例，由模型决定画幅。
- 易尚云 Nano 默认异步 POST `/v1/images/task`；可以通过现有折叠路径设置选择同步接口。迅客默认同步，避免把另一域名的任务接口未经验证设为默认。
- 返回 `data.id`、`data.status` 时，只在同一来源 GET `/v1/images/task/{id}`，验证任务编号。`succeeded` 解包 `data.data[].url`；排队/处理中持续等待，无总时限。失败、未知状态、查询异常和取消保留任务编号，绝不再次 POST。
- 本机输入转换为带正确 MIME 的 data URL，已有 HTTPS 图片经本地内容校验后保留链接；不额外上传到第三方图床。**文档仅给出公网 URL 示例，未明确承诺 Base64 支持，因此真实本机参考图调用仍需服务商验证。**
- 此文档未定义 Nano / GPT-Image 的独立 `image_size`、`resolution` 或像素 `size` 字段。不得虚构参数或改写模型名；调用详情显示所选档位未独立传递，实际规格按完整模型 ID。文档示例的 `_2k` 后缀不能泛化成所有模型的命名规则。
- 修复对 `unsupported request URL path` 的 HTTP 500 分类：属于接口配置/适配问题，不能误报暂时不可用。

参考文档：
- https://yishangcloud.apifox.cn/446999954e0.md
- https://yishangcloud.apifox.cn/449142385e0.md
- https://yishangcloud.apifox.cn/453495338e0.md
- https://yishangcloud.apifox.cn/453497600e0.md

测试仅使用模拟服务。覆盖同步、多图、URL/数据链接顺序、Auto/固定比例、精确模型名、异步超过 60 秒、排队、成功、失败、取消、错任务编号及无重复提交；不宣称已通过真实付费调用。
