# V0.1.86 源码交付记录（2026-11-27）

## 范围与基线

用户要求整理 V0.1.86 源码、构建说明、脱敏完整项目并上传 GitHub。本次按私有源码交付执行。
- 原应用源码：`d46549e9b59defa50fe164d50157fd9638195c08`，正式标签 `v0.1.86` 保持不变。
- 交付流程提交：`227a79ab7c2449bf22bd082b6b60fcd558782b4c`。
- [私有交付附件](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/releases/tag/source-handoff-v0.1.86-45982373801-1)。
- [Windows 验证任务](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/actions/runs/45982373801)，任务结论 success，job 140449263687。
- 未变更应用版本，未运行客户端发布脚本，未修改本机安装或本机工作树。由于本机执行工具持续超时，文件导出、验证和附件上传在 GitHub 的干净 Windows 环境完成。

原始源码 ZIP 使用 git archive 从固定提交导出，包含 572 个已跟踪文件，没有 Git 历史及本机未提交内容。脱敏工程使用固定源码白名单，保留所有应用代码、测试、构建脚本及资源，去除内部记录和验收截图，替换原仓库账号和已识别本机个人路径。第三方作者及许可证保持原样。扫描明确允许测试中用于拒绝带凭据 URL 的保留域名样例；其他凭据 URL 及高置信密钥模式阻断交付，不记录匹配值。

完整脱敏工程带经原始 SHA-256 验证的 LibreOffice 运行资源和许可证，原运行档案 569261301 字节，SHA-256 `273f1950d00acd87597a9add2a6e0ef4c027ae44be2986cdc8017db209ac35ab`。不带 node_modules、依赖缓存、真实项目或用户配置；首次安装依赖仍需网络。原始 ZIP 含私有内部文档，协作交接应使用脱敏 ZIP 并遵守 UNLICENSED 授权边界。

## 本次验证

- Windows x64，Node.js v24.22.3，pnpm 11.25.0。
- 在脱敏工程目录完成冻结依赖安装：通过。
- 41 个测试文件、396 项测试全部通过，失败 0。
- TypeScript / Vite 生产构建与 Windows desktop:pack：通过。
- 460 个包内文件、源码与许可证审计：通过。
- 脱敏候选 ASAR SHA-256：`c6f203221ba41179c7ec1eac42750a2f5572a6522fa1a40978aa14a7c8aced11`。这是脱敏重建候选，不声称与已发布原包字节相同。
- 真实 Office 转 PDF：通过。
- 打包程序隐藏窗口离线验收：进程退出 0，report.ok 为 true，无 errors。
- 两份 ZIP CRC、成员路径、逐文件清单、敏感文本规则检查：通过。
- 六个附件先上传私有草稿，每个附件 GitHub 返回的大小与 SHA-256 均与本地生成值一致，然后才开放该私有预发行存档。它不属于客户端更新通道。

## 远端附件核对

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| BUILDING-v0.1.86.md | 6955 | 0794148314b532bfab6be071e7c381fb94d408bdf8d26efea0a596c4f719f213 |
| SANITIZATION-REPORT.json | 961 | 2223f3412143e312f2308b3581eb4cf2dc3c1ddb6750db1c355bad9e29a24e00 |
| SHA256SUMS.txt | 481 | a6325423647b69a99b8aac6fef3f9e690e44df361fdff3f8d491a1f740a116e1 |
| Twin-Stars-Studio-v0.1.86-sanitized-project.zip | 532581221 | 03496cc44652c27c2086c397750be6a34802fbf1557a69433bf4b0ea2e4093b2 |
| Twin-Stars-Studio-v0.1.86-source.zip | 16544552 | 4b6147a53493201a51cf145397256eed0abf636ddabc62f4ee6661094c0a48b3 |
| VALIDATION.json | 680 | 429ffc331a9cc591a1aeebaef96746de8d7b574ac802aa2bda6376cdf0244499 |

交付项目内另含 HANDOFF-MANIFEST.json，每个交付文件都有大小和 SHA-256。VALIDATION.json 和 SANITIZATION-REPORT.json 同时位于完整工程 ZIP 内及独立附件中。

上传后重新查询公开仓库，最新客户端仍为 v0.1.86，Release ID 459053175；六个公开安装及更新附件的名称和 SHA-256 与本次交付前一致。

该私有存档的 `source-handoff-*` 标签指向交付工具提交；精确原始应用源码以明确命名的 source.zip 和记录的 d46549e 提交为准。GitHub 自动生成的 Source code 链接不是本次验收附件。未覆盖原客户端 Release 或移动既有版本标签。
