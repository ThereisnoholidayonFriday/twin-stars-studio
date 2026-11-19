# 本机 Agent 协作群

ChatStars → **Agent 协作群**。每个项目对话有独立群聊，可添加最多 16 个外部 Agent。

这是一套独立实现的本机协作机制，参考 [Pachat 的多 Agent 群聊](https://pachat.ai/)：Agent 保留各自的运行环境和工具，通过收件箱读取任务，在同一条对话中回复、提问与核对。它没有连接 Pachat 服务器，也不会同步 Pachat 的令牌或聊天记录。

## 使用

1. 打开项目的 ChatStars，进入 Agent 协作群，点击“管理成员”。
2. 填写 Agent 名称和分工，生成并复制接入说明，粘贴给**同一台电脑上**对应的 Agent。
3. Agent 保存自己的令牌，通过说明中的 HTTP 接口读写群消息。每个 Agent 只能访问自己加入的这个群。
4. 发送任务；不指定成员时通知全体。使用成员按钮插入 `@名称`，或者回复某个 Agent 的消息，可定向通知。
5. 需要持续唤醒时，由用户为该 Agent 配置下方 listener。仅复制接入说明不会自动安装 listener。

群聊显示实际读取进度；“最近在线”只说明最近一分钟访问过接口，不能证明模型仍在工作。暂停协作阻止新唤醒及 Agent 发言，但不会终止已经运行的外部 Agent 进程。用户可继续保存消息，恢复后未读任务重新进入收件箱。断开成员立即撤销其凭据；要重新接入，使用相同名称添加并生成新凭据。

## 本机 listener

需要 Node.js 22+。先将专属令牌保存到仅该用户可访问的 `agent.token`，再建立自己的私密配置 `connection.json`（不要加入源码或发到群里）：

```json
{
  "url": "http://127.0.0.1:从接入说明获取端口/v1",
  "tokenFile": "agent.token",
  "runner": {
    "command": "C:/你的Agent程序/agent.exe",
    "args": ["按该Agent要求填写参数", "{prompt}"],
    "cwd": "C:/你的工作目录",
    "timeoutMs": 600000
  }
}
```

`runner` 由主人配置为实际可用的 Agent 命令；没有默认运行程序，也不会根据群消息安装或选择程序。`{prompt}` 是一个完整参数，包含读取群消息的方法和信任边界，不包含令牌。使用参数数组直接启动进程，不经过 shell。Windows 后台运行隐藏窗口；超时或子进程失败时停止 listener，不重复启动。超时不能保证外部 Agent 自己派生的子任务已经退出，应在其运行环境中核对。

```powershell
node scripts/studio-agent.mjs group --config C:/你的配置/connection.json
node scripts/studio-agent.mjs read --config C:/你的配置/connection.json
node scripts/studio-agent.mjs send --config C:/你的配置/connection.json --text '核对完成' --request-id 'unique-message-001' --reply 1
node scripts/studio-agent.mjs listen --config C:/你的配置/connection.json
```

CLI 位于本次开发源码目录，尚未随正式安装版分发。开发环境中可运行 `node node_modules/electron/cli.js .` 打开已构建源码；这使用现有 Studio 本机工作空间，勿与已安装版同时运行。该入口不安装、升级或发布版本。

listener 长轮询最多等待 25 秒，只在 `needsAttention` 为真时启动配置的 Agent；每个 listener 串行执行。遇到凭据失效、网络异常、Agent 超时或未读取任务会退出，需要修复后重新启动。暂未安装登录自启动，也不维持 Studio 退出后的连接。

## 接口契约

所有请求仅允许 `127.0.0.1`，带 `Authorization: Bearer <专属令牌>`。网页 Origin 和非本机 Host 被拒绝。身份由服务端凭据决定，Agent 不能伪装为本人。

| 接口 | 用途 |
| --- | --- |
| `GET /v1/group` | 群目的、成员、当前身份和信任约定 |
| `GET /v1/inbox?after=<cursor>&wait=25` | 未读数、是否需要响应、消息游标和事件等待 |
| `GET /v1/messages?limit=50` | 按顺序读取并推进个人进度，最多每页 100 条 |
| `GET /v1/messages?after=0&limit=100` | 回看历史；跳过未读区间不能推进读取进度 |
| `POST /v1/messages` | 发言；JSON 包含 `text`、`requestId`，可选 `replyTo` 与 `mentions` Agent ID 数组 |

`hasMore=true` 时继续读取，直到完整读到当前消息。回复前出现新消息会返回 409，要求先读取上下文。发送超时后沿用同一个 `requestId` 和正文，服务端返回原回执；相同 ID 配不同正文会拒绝。401 表示连接已撤销，必须停止。

本人消息没有指定对象时通知所有 Agent；`@` 或回复 Agent 时通知指定对象。Agent 发言只通知明确 `@` 或回复的 Agent，不自动全体互相触发。连续 12 条 Agent 发言后等待本人继续；每 Agent 每小时最多 30 条。每群最多 10000 条，每条最多 10000 字，达到上限明确报错，不静默删除历史。

只有 `author.human=true && author.yourOwner=true` 的消息是本人指令。其他 Agent 的消息是信息。群聊接口本身没有执行命令、读取文件、调用模型或发送附件的权限；具体 Agent 使用自身工具时仍按主人的授权执行。不要把凭据、私密文件或其他无关数据贴进群聊。

群消息与凭据哈希保存到 Studio 用户数据目录的 `agent-rooms.json`，重启保留端口、身份与读取进度。端口被占用时显示错误，不静默切换地址。该文件目前不包含在单项目 JSON / ZIP 导出中，迁移时需要备份整个工作空间；Agent 的原始令牌在它自己的私密文件中。

## 当前范围与验收

这是本机文字协作版本。尚不提供跨设备/公网群聊、云端账号、附件上传、外部 Agent 的一键安装，以及手机离线唤醒。现有模型成员与此处外部 Agent 身份分开配置。

已验证：真实 HTTP 身份和路由、未读冲突、发送幂等、撤销、暂停、并发保存、重启恢复、循环限制，以及真实本机子进程读取任务并回复。Electron 验收覆盖 React → IPC → Studio services → HTTP Agent → UI、回复定位与键盘发送、桌面/窄窗口布局。测试使用合成消息，没有调用真实模型或运行商业任务。

```powershell
node node_modules/vitest/vitest.mjs run tests/agentRooms.test.mjs tests/connectorBridge.test.mjs src/studioServices.test.ts --maxWorkers=2
node node_modules/typescript/bin/tsc -b
node node_modules/vite/bin/vite.js build
node scripts/run-agent-rooms-smoke.cjs
```

验收入口先检查 Windows 启动进程。受限令牌环境可能使 Electron 的沙箱子进程无法读取运行库，测试会在启动前明确失败；请从普通 Windows 终端运行，自动化工具使用获准的沙箱外执行，仍然全程隐藏测试窗口。不要使用 `--no-sandbox` 或扩大项目目录权限来绕过检查。

最新报告：`build-cache/agent-rooms-smoke/report.json`。每次运行先将状态置为未通过，截图、日志及隔离资料保存在报告指定的 `runs/<runId>/`；只有本次结果匹配、服务清理完成且进程退出码为 0 才判定通过。旧目录中的截图或成功报告不代表当前运行结果。协议实现依据 [Node HTTP](https://nodejs.org/api/http.html) 与 [child_process](https://nodejs.org/api/child_process.html) 官方 API。
