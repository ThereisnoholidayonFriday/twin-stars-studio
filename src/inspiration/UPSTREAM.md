# 灵感画布适配来源

上游：https://github.com/zhaozhinan0707/anan-bang-ni-tui

固定版本：`874ad95c352c3fdc6186b8915364e16426502a66`（公开 main，桌面源码 1.5.2）。

原始授权：MIT，见本目录 `LICENSE`。

`main.jsx`、CSS、文档解析、粘贴处理和技能导入来自上游；`bridge.js`、`entry.js`、`embedded.css` 和宿主 `InspirationCanvas.tsx` 为 Twin Stars 适配。桌面服务在 `desktop/inspiration-service.cjs`；内置技能由上游 Rust 默认技能定义与其反推 Markdown 转换而来，保留 MIT 授权。

适配将原生窗口、账户、模型凭据、更新、收藏、持久化、原图保存替换为宿主实现。字体来自所锁定的 `@excalidraw/excalidraw@0.18.1` 分发包，并与画布一并本地提供。独立浏览器扩展、Blender 插件和共享盘后台不在本次移植范围。
