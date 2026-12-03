# Twin Stars Studio · 开发工作区快照

这是 2026-12-03 整理的本机开发源码快照，分支为 `codex/studio-workspace-20261203`，保留原有 `package.json` 版本 **0.1.82**。当前发布版本 **0.1.86** 位于 [main](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/tree/main)；产品功能说明见 [稳定版 README](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/main/README.md)。

快照保存本机代码状态和开发资料，不替代稳定版，不表示新的客户端版本。旧功能实现仍可从仓库标签和提交历史查阅。

收录核心源码、测试、构建配置、锁文件、`public/` 静态素材、22 份设计原型源码、工作台原型，以及历史维护脚本。排除了浏览器 profiles、真实用户数据、凭据、依赖和构建缓存、设计验收截图及内部私有叙述。

```powershell
git clone --recurse-submodules --branch codex/studio-workspace-20261203 https://github.com/ThereisnoholidayonFriday/twin-stars-studio.git twin-stars-studio-workspace
cd twin-stars-studio-workspace
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

环境和详细步骤见 [BUILDING.md](BUILDING.md)；版本与附件入口见 [源码索引](https://github.com/ThereisnoholidayonFriday/twin-stars-studio/blob/main/docs/source-index.md)。`.design-rules` 为公开第三方子模块，克隆时需保留 `--recurse-submodules`。

**历史工具说明：** 本机修复、安装替换及真实 API 验收脚本可能访问应用配置、修改安装目录或产生外部请求，不属于上面的默认流程。`scripts/research-harness/` 仅保留历史 README，没有对应实现，不应照其中的历史命令执行。部分设计预览页引用了未交付的验收截图。

2026-12-03：使用 Node.js 24.22.3、pnpm 11.25.0，在独立副本安装锁定依赖后，41 个测试文件、396 项测试全部通过；TypeScript 检查与 Vite 生产构建通过。构建保留大文件分块提示，本次未重新执行桌面打包或真实 API 验收。 快照验证状态独立于 0.1.86 的既有交付验收。

项目维持现有 `UNLICENSED`；公开源码未授予新的开源许可证。第三方组件保留各自许可证。本次上传不发布或推送客户端更新。