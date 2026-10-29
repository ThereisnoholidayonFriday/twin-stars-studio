# 微信连接：Hermes Agent

入口为 **设置与连接 → 微信遥控**。该页使用真实 HTTP 接口检测与配置 Hermes，不再生成模拟配对码。

## 部署与扫码

1. 按 [Hermes 官方安装说明](https://hermes-agent.nousresearch.com/docs/getting-started/installation) 部署 Hermes，并配置其模型服务。
2. 在 Hermes 环境执行 `hermes gateway setup`，选择 **Weixin**。在手机微信中扫描 Hermes 提供的二维码并确认。凭据由 Hermes 保存到其账号目录，Twin Stars 不读取该目录。
3. 将页面生成的配置片段合并进对应 Profile 的 `.env`，不要覆盖原文件。启用 API Server，在服务端设置强随机 `API_SERVER_KEY`；本机监听 `127.0.0.1:8642` 即可。
4. 执行 `hermes gateway` 启动网关。填写软件中的 API 地址及相同的 API_SERVER_KEY，点击“检测接口连接”。
5. 执行 `hermes dashboard` 打开通道管理。Dashboard 地址通常为 `http://127.0.0.1:8080`，其会话令牌与 API_SERVER_KEY 不同。Dashboard 使用 `X-Hermes-Session-Token`；如使用固定令牌，在启动 Hermes Dashboard 的环境中配置 `HERMES_DASHBOARD_SESSION_TOKEN`。令牌仍需遵循 Hermes 自身的认证规则，软件不会绕过其登录或权限检查。
6. 填写 Dashboard 地址和会话令牌，点击“读取微信状态”。确认授权用户 ID 和通知会话，点击“应用并启用微信”；按提示在 Hermes 中启动或重启网关，然后刷新状态。

非默认 Profile 的命令为 `hermes --profile <名称> gateway setup`、`hermes --profile <名称> gateway` 和 `hermes --profile <名称> dashboard`。软件向 API Server 使用 `/p/<profile>/...`，向 Dashboard 使用 `?profile=<profile>`。远程服务使用 HTTPS；本机回环地址可使用 HTTP。

## 两套接口

| 用途 | 服务 | 认证 | 路由 |
| --- | --- | --- | --- |
| 健康检查 | API Server | 无 | `GET /health` |
| 网关与微信状态 | API Server | `Authorization: Bearer <API_SERVER_KEY>` | `GET /health/detailed` |
| 可用模型标识 | API Server | 同上 | `GET /v1/models` |
| 微信通道元数据与状态 | Dashboard | `X-Hermes-Session-Token` | `GET /api/messaging/platforms` |
| 应用或停用微信配置 | Dashboard | 同上 | `PUT /api/messaging/platforms/weixin` |
| 通道诊断（不发送消息） | Dashboard | 同上 | `POST /api/messaging/platforms/weixin/test` |

上述路由核对自 [Hermes API Server 源码](https://github.com/NousResearch/hermes-agent/blob/main/gateway/platforms/api_server.py)、[Dashboard messaging 路由](https://github.com/NousResearch/hermes-agent/blob/main/hermes_cli/web_routers/messaging.py) 和 [请求模型](https://github.com/NousResearch/hermes-agent/blob/main/hermes_cli/web_models.py)。新旧版本能力不一致时，软件会显示 404 或不支持的配置字段，不猜测接口。扫码流程依照 [官方 Weixin 文档](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/weixin)。

## 状态与凭据

- “服务可达”只表示 `/health` 确认该地址是 Hermes API Server。“接口已验证”和“微信已连接”分别判断，不以 HTTP 200 冒充微信登录成功。
- “应用并启用微信”确实调用 Hermes Dashboard 写入配置；保存到本机和应用到 Hermes 为两个独立操作。软件不会自动重启 Hermes，也不会根据配置写入成功显示“微信已连接”。
- 微信 Token 留空表示保留 Hermes 已保存的凭据。启用“仅授权用户”必须填写至少一个用户 ID；微信昵称不能代替 ID。普通微信群消息是否可达由 iLink 决定，以私聊机器人为主。
- API、Dashboard、微信令牌仅存在当前微信设置页面的内存中。切换设置板块、刷新、离开页面后清除；不写入 IndexedDB、项目备份、配置片段或日志。
- 地址、Profile、账号 ID、授权用户和通知会话等非密钥配置保存到本机工作区。配置片段只是可复制/下载的合并示例，不修改 Hermes 文件。
- 本机桥接只暴露明确的 Hermes 操作，检查来源和请求头、限制请求与返回体大小、拒绝重定向，不代理终端命令，不调用付费模型，不发送测试消息。

## 运行与测试

使用 `pnpm dev` 或 `pnpm preview` 启动应用，二者均挂载本机 Hermes 桥接；只部署 `dist/` 静态文件时不具备桥接后端。纯静态部署需要另外部署相同的后端适配层。

`pnpm test` 覆盖真实本机 HTTP 合约测试、独立令牌路由、Profile、授权失败、跨源拒绝、请求边界和凭据保存边界。`tests/fixtures/hermes-server.mjs` 是隔离浏览器验证使用的本机假服务，版本显示 `CONTRACT TEST FIXTURE`；它不连接微信或模型。

当前可用范围是 **连接检测、微信通道配置和状态诊断**。手机扫码、Hermes 部署和真实账号登录需完成上述步骤；**微信直接控制 Twin Stars 本机项目/画布的任务桥接尚未实现**，不应把 Hermes 通道已连接当作本机项目远控已接通。
