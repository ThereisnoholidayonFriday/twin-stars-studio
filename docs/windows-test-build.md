# Windows 安装测试版

当前构建：Twin Stars Studio 0.1.0，Windows x64，Electron 45.1.0。

## 安装与启动

运行 `release/Twin-Stars-Studio-0.1.0-test-x64-Setup.exe`，选择安装位置。安装后可从桌面或开始菜单启动，不需要安装 Node.js、pnpm，也不需要保持浏览器预览服务运行。默认安装到当前用户，不需要管理员权限。

此包为未购买代码签名证书的内部测试版，Windows 可能显示“未知发布者”。仅使用当前交付目录中的安装程序；SHA-256 见同目录的校验文件。

## 项目与数据

- 桌面版有独立且固定的应用来源，不占用 5173 或其他本地网页端口。
- 项目、素材和导入原文件保存在 `%APPDATA%\Twin Stars Studio` 下的 Chromium 本地资料库。
- 关闭或更新程序后保留数据；卸载程序默认保留本地资料。请仍定期使用界面右上角的“导出项目备份”保存 JSON。
- 网页预览的项目不会自动迁入桌面版：先在网页导出项目备份，再在桌面版“工作空间”点击“导入项目”。
- 程序安装目录只存放程序文件，不要在那里保存唯一的项目备份。

## 测试范围

优先测试项目新建、图片导入、画布节点、连线、分组、复制、调色与尺寸调整、导出备份，以及退出后重新打开项目。

本地图片工具可以实际运行。AI 生图、部分模型任务仍为交互演示或参数记录，不因打包变成真实模型调用。Hermes 接口桥接包含在程序内，但 Hermes 本身仍需另行部署、登录微信。

## 开发构建

```powershell
pnpm install
pnpm desktop:dev
pnpm desktop:dist
```

安装包输出在 `release/`，可直接运行的解包版在 `release/win-unpacked/`。构建使用官方 Electron 运行时和 electron-builder NSIS，不包含个人项目、浏览器数据、API 令牌、源码目录或开发服务器。

自检模式会使用独立资料目录且自动退出，不写入正常桌面项目：

```powershell
& '.\release\win-unpacked\Twin Stars Studio.exe' --smoke-test "--smoke-output=$PWD\release\smoke-test"
```

自检输出 `report.json` 与窗口截图；它确认已打包程序、渲染界面、固定应用来源和 IndexedDB 可用性，不替代人工交互和重启后的数据核验。

本次检查结果：121 项单元测试通过，生产构建和 NSIS 安装包构建成功；打包后的 exe 隔离启动返回退出码 0，界面包含工作空间与无限画布入口，IndexedDB 和内置 Hermes 路由可用，渲染错误为空。安装程序未在当前电脑正式安装，以便保留用户自选安装位置及测试过程。
