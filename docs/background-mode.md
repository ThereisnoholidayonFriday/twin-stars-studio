# 0.1.13：系统托盘与后台运行

点击窗口关闭按钮后，软件隐藏到 Windows 系统托盘，保留页面和正在执行的请求。点击托盘图标，或右键选择「打开 Twin Stars Studio」，会恢复同一窗口。再次从桌面快捷方式启动也会恢复已有窗口。

真正结束软件请在托盘菜单选择「退出软件」，或在窗口的「文件」菜单选择「退出」。系统关机和软件更新退出不会被后台运行拦截。后台页面不启用 Chromium 的定时器降频，以便现有任务与异步结果轮询继续执行。

保留 0.1.12 的 API Key 本机加密保存与启动自动恢复功能。后台运行功能无需重新配置模型。

验证：269 项测试通过，包括窗口关闭拦截、托盘恢复、真正退出、更新退出、系统关机与托盘不可用时的处理。`--tray-smoke` 在独立数据目录使用实际 Electron 托盘检查关闭后窗口未销毁、后台定时器继续执行，以及窗口恢复。

维护用 `--quit` 参数向当前单实例发送正常退出请求；无正在运行的实例时直接退出，不额外打开窗口。

实现参考：[Electron Tray](https://www.electronjs.org/docs/latest/api/tray)、[BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window)。

2026-11-02 已安装至 `E:\Twin Stars studio`，版本 0.1.13。最终安装包的真实桌面自检 `backgroundClosePassed`、`backgroundTimerPassed`、`backgroundRestorePassed`、`credentialsRecoveredAfterRestart` 均为 true，错误列表为空。安装文件与验收包一致。数据备份：`release/local-update-backup-20261102-095000`；验收报告：`release/background-mode/tray-smoke/report.json`。
