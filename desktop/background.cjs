/** Closing a window hides it; explicit quit and OS shutdown still terminate normally. */
function createBackgroundController({
  app,
  window,
  Tray,
  Menu,
  icon,
  nativeUpdater,
}) {
  const tray = new Tray(icon);
  let quitting = false;
  const show = () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  const quit = () => {
    quitting = true;
    app.quit();
  };
  tray.setToolTip("Twin Stars Studio · 后台运行");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开 Twin Stars Studio", click: show },
      { label: "关闭窗口后继续在后台运行", enabled: false },
      { type: "separator" },
      { label: "退出软件", click: quit },
    ]),
  );
  tray.on("click", show);
  tray.on("double-click", show);
  window.on("close", (event) => {
    if (quitting || tray.isDestroyed()) return;
    event.preventDefault();
    window.hide();
  });
  const allowQuit = () => {
    quitting = true;
  };
  app.on("before-quit", allowQuit);
  nativeUpdater?.on("before-quit-for-update", allowQuit);
  window.on("query-session-end", allowQuit);
  window.on("session-end", allowQuit);
  app.on("will-quit", () => {
    if (!tray.isDestroyed()) tray.destroy();
  });
  return { show, quit, cancelQuit: () => { quitting = false; }, isAvailable: () => !tray.isDestroyed() };
}
module.exports = { createBackgroundController };
