# Twin Stars Studio

提供独立灵感画布与文件驱动视觉制作的本地工作台。本文对应 0.1.86。

[全部源码索引](docs/source-index.md) · [V0.1.86 源码与完整脱敏项目下载](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/source-handoff-v0.1.86-45982373801-1) · [V0.1.86 构建说明](docs/building-v0.1.86.md)

交付页提供原始源码、含 Office 运行资源的完整脱敏工程、构建说明、脱敏报告、验收报告和 SHA-256。请选择明确命名的交付附件；GitHub 自动生成的 Source code 链接对应交付工具提交，不代替已验证的两份 ZIP。源码与交付附件已公开，无需登录即可访问和下载。完整源码索引还提供本机 0.1.82、0.1.27 开发归档与 0.1.1 初始版本，保留设计原型、历史维护脚本、旧版技能及适配器。


[下载最新版本](https://github.com/ThereisnoholidayonFriday/twin-stars-studio-releases/releases/latest)。联网安装器小于 50 MB，安装时联网下载并校验完整组件。

上传产品和图需 → 理解资料 → 完整方案 → **方案确认** → 代表样图与复核 → **样图确认** → 剩余图位制作与复核 → 定向返修 → 采用、导出与复用。

新建项目选择“灵感画布”或“视觉制作”，两个类型分别管理。“灵感画布”提供绘制、素材导入、节点、提示词反推、生图与编辑、多视角、技能、原图取回、导出和备份，使用宿主模型设置；已有普通对话保留为历史项目。

资料、可读内容、工作文档和结果分别落盘。`图需.json` 是图位规格与文案的结构化来源；产品档案、规则和提示词以 Markdown 保存。模型修改形成新版本，原件和旧图片保留。未知的生图请求先核对，不能自动重发。

三栏工作台将项目会话、专项上传、图需表格、图片版本、文件编辑与差异放在同一项目。资产库、品牌库、提示词库与文档型 Skill 保持独立入口，引用固定版本。Skill 附带脚本不执行。

保留 Electron、现有模型兼容协议、凭据加密及用户自主更新。旧画布、外链文件夹、群聊、微信、MCP/Lovart、通用 HTTP 工具、Max 执行器、图片图层编辑器和 PSD/PSB 导出已退出运行及打包路径。

[使用说明](docs/user-guide.md) · [架构与验收记录](docs/internal-file-workflow-20261120.md) · [发布约定](docs/github-releases.md)

## 开发

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
pnpm workflow:smoke
```

浏览器开发环境使用 `build-cache/workflow-dev` 的隔离文件空间。加密密钥和自动更新仅在桌面版可用。Windows Electron 验收必须从普通进程运行；不要关闭 Electron 沙箱或扩大目录权限。`workflow:smoke` 使用隐藏窗口、隔离项目与离线模型，不调用付费接口。

`pnpm desktop:pack` 生成本地未发布候选；`pnpm desktop:dist` 构建安装包。发布仍必须由用户单独明确指示，不因构建、测试或提交代码自动发布。
