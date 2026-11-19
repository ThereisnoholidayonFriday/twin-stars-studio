import { it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createBackgroundController } from "../desktop/background.cjs";
function setup() {
  const app = new EventEmitter(),
    window = new EventEmitter(),
    nativeUpdater = new EventEmitter();
  app.quit = vi.fn(() => app.emit("before-quit"));
  Object.assign(window, {
    isDestroyed: () => false,
    isMinimized: () => true,
    hide: vi.fn(),
    show: vi.fn(),
    restore: vi.fn(),
    focus: vi.fn(),
  });
  let tray;
  class Tray extends EventEmitter {
    constructor() {
      super();
      tray = this;
    }
    setToolTip() {}
    setContextMenu(value) {
      this.menu = value;
    }
    isDestroyed() {
      return !!this.destroyed;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  const controller = createBackgroundController({
    app,
    window,
    nativeUpdater,
    Tray,
    Menu: { buildFromTemplate: (v) => v },
    icon: "test.ico",
  });
  return { app, window, nativeUpdater, controller, tray };
}
it("hides the window without quitting or destroying it", () => {
  const { window, app } = setup(),
    preventDefault = vi.fn();
  window.emit("close", { preventDefault });
  expect(preventDefault).toHaveBeenCalled();
  expect(window.hide).toHaveBeenCalled();
  expect(app.quit).not.toHaveBeenCalled();
});
it("reopens the existing window from tray clicks and menu", () => {
  const { tray, window } = setup();
  tray.emit("click");
  expect(window.restore).toHaveBeenCalled();
  expect(window.show).toHaveBeenCalled();
  tray.menu[0].click();
  expect(window.show).toHaveBeenCalledTimes(2);
});
it("allows an explicit tray exit and destroys its tray icon", () => {
  const { tray, app, window } = setup();
  tray.menu.at(-1).click();
  const preventDefault = vi.fn();
  window.emit("close", { preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
  expect(app.quit).toHaveBeenCalled();
  app.emit("will-quit");
  expect(tray.isDestroyed()).toBe(true);
});
it.each(["app", "update", "shutdown"])("does not intercept %s exit", (type) => {
  const { app, window, nativeUpdater } = setup();
  if (type === "app") app.emit("before-quit");
  else if (type === "update") nativeUpdater.emit("before-quit-for-update");
  else window.emit("query-session-end");
  const preventDefault = vi.fn();
  window.emit("close", { preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
});
it("does not hide a window when its tray is no longer available", () => {
  const { tray, window } = setup();
  tray.destroy();
  const preventDefault = vi.fn();
  window.emit("close", { preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
});

it('restores tray hiding after a quit was cancelled because saving failed',()=>{
 const {controller,window}=setup();controller.quit();controller.cancelQuit();const preventDefault=vi.fn();window.emit('close',{preventDefault});expect(preventDefault).toHaveBeenCalled();expect(window.hide).toHaveBeenCalled();
});
