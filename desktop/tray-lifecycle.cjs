function installTrayLifecycle({
  app,
  window,
  Tray,
  Menu,
  icon,
  service,
  dialog,
  isClosing,
  setClosing,
}) {
  const tray = new Tray(icon);
  const show = () => {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  let asking = false;
  const quit = async () => {
    if (isClosing() || asking) return;
    if (service.runner.count()) {
      asking = true;
      show();
      let choice;
      try {
        choice = await dialog.showMessageBox(window, {
          type: "question",
          buttons: ["继续后台运行", "保存进度并退出"],
          defaultId: 0,
          cancelId: 0,
          message: "仍有项目正在执行",
          detail: "退出会暂停任务并保存已完成内容。",
        });
      } finally {
        asking = false;
      }
      if (choice.response !== 1) return;
    }
    setClosing(true);
    try {
      await service.close();
      app.quit();
    } catch (e) {
      setClosing(false);
      show();
      dialog.showErrorBox("保存未完成", e.message);
    }
  };
  tray.setToolTip("Twin Stars Studio · 后台运行");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开 Twin Stars Studio", click: show },
      { type: "separator" },
      { label: "保存进度并退出", click: quit },
    ]),
  );
  tray.on("double-click", show);
  tray.on("click", show);
  let informed = false;
  window.on("close", (event) => {
    if (isClosing()) return;
    event.preventDefault();
    window.hide();
    if (!informed) {
      informed = true;
      tray.displayBalloon?.({
        title: "已转入托盘",
        content: "任务继续在后台运行。点击托盘图标返回；右键可退出软件。",
      });
    }
  });
  app.on("will-quit", () => tray.destroy());
  return { tray, show, quit };
}
module.exports = { installTrayLifecycle };
