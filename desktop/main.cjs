const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  protocol,
  session,
  safeStorage,
  shell,
  Tray,
  clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { atomic, read } = require("./service-storage.cjs");
const smoke = process.argv.includes("--smoke-test");
const outputArg = process.argv.find((v) => v.startsWith("--smoke-output="));
const output = outputArg
  ? path.resolve(outputArg.slice(15))
  : path.join(app.getPath("temp"), "twin-stars-workflow-smoke");
const profile = smoke
  ? path.join(output, "profile")
  : path.join(app.getPath("appData"), "Twin Stars Studio");
app.setName("Twin Stars Studio");
app.setPath("userData", profile);
if (smoke) app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "twin-stars",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
let window,
  service,
  closing = false,
  updates,
  trayLifecycle;
const errors = [];
async function closeAfterRenderer() {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed())
    await window.webContents.executeJavaScript("window.__twinPrepareClose?.()", true);
  await service.close();
}
if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      await fs.mkdir(profile, { recursive: true });
      const { desktopHandler, isAppUrl, canOpenExternal } =
        await import("./protocol.mjs");
      const credentials =
        require("./model-credentials.cjs").createCredentialStore(
          profile,
          safeStorage,
        );
      protocol.handle(
        "twin-stars",
        desktopHandler(path.join(__dirname, "../dist")),
      );
      Menu.setApplicationMenu(null);
      window = new BrowserWindow({
        width: 1480,
        height: 980,
        minWidth: 1050,
        minHeight: 720,
        show: !smoke || process.argv.includes("--smoke-tray"),
        backgroundColor: "#f6f5f2",
        title: "Twin Stars Studio",
        icon: path.join(__dirname, "../public/twin-stars.ico"),
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
          backgroundThrottling: !smoke,
          offscreen: smoke && !process.argv.includes("--smoke-tray"),
        },
      });
      window.webContents.setWindowOpenHandler(({ url }) => {
        if (canOpenExternal(url)) void shell.openExternal(url);
        return { action: "deny" };
      });
      window.webContents.on("will-navigate", (event, url) => {
        if (!isAppUrl(url)) event.preventDefault();
      });
      session.defaultSession.setPermissionRequestHandler((_w, _p, callback) =>
        callback(false),
      );
      const notify = (value) => {
        if (!window.isDestroyed())
          window.webContents.send("workflow:changed", value);
      };
      const options = { profile, credentials, notify, dialog, window, shell, downloadsPath: app.getPath('downloads') };
      if (smoke)
        Object.assign(
          options,
          await require("./workflow-fixture.cjs").fixture(),
          {
            dialog: {
              async showSaveDialog() {
                return {
                  canceled: false,
                  filePath: path.join(output, "交付验收.zip"),
                };
              },
            },
          },
        );
      // Exercise the packaged parsing worker; only paid model calls are fixtures.
      if (smoke) delete options.parse;
      service = require("./workflow-service.cjs").createWorkflowService(
        options,
      );
      await service.recover();
      const handle = (name, fn) =>
        ipcMain.handle(name, async (event, ...args) => {
          if (
            event.sender !== window.webContents ||
            event.senderFrame !== window.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("请求来源无效");
          return fn(...args);
        });
      handle("workflow:call", (action, input) => service.call(action, input));
      handle("workflow:copy", async (text) => {
        if (typeof text !== "string" || text.length > 2000000)
          throw new Error("复制内容无效");
        await clipboard.writeText(text);
        return true;
      });
      handle("workflow:credentials", async (action, value) => {
        if (action === "list")
          return (await credentials.list()).map(({ id, baseUrl }) => ({
            id,
            baseUrl,
          }));
        if (action === "save") return credentials.save(value);
        if (action === "remove") return credentials.remove(value);
        throw new Error("凭据操作无效");
      });
      const prefPath = path.join(profile, "update-preferences.json");
      updates = new (require("./update-service.cjs").UpdateService)(
        require("electron-updater").autoUpdater,
        {
          version: app.getVersion(),
          enabled: app.isPackaged && !smoke,
          autoCheck: (await read(prefPath, { autoCheck: true })).autoCheck,
          savePreferences: (value) => atomic(prefPath, value),
        },
      );
      updates.on("state", (value) => {
        if (!window.isDestroyed())
          window.webContents.send("workflow:updates", value);
      });
      handle("workflow:updates", async (action, input) => {
        if (action === "state") return updates.snapshot();
        if (action === "check") return updates.check();
        if (action === "download") return updates.download();
        if (action === "preferences") return updates.preferences(input);
        if (action === "install") {
          if (!updates.enabled || updates.state.status !== "downloaded")
            throw new Error("更新尚未下载完成");
          await closeAfterRenderer();
          await service.backup();
          for (const directory of ["IndexedDB", "Local Storage"]) {
            const source = path.join(profile, directory);
            if (await fs.stat(source).catch(() => null))
              await fs.cp(
                source,
                path.join(
                  profile,
                  "legacy-backups",
                  Date.now().toString(),
                  directory,
                ),
                { recursive: true, errorOnExist: true, force: false },
              );
          }
          closing = true;
          const installed = updates.install();
          if (!installed) closing = false;
          return updates.snapshot();
        }
        throw new Error("更新操作无效");
      });
      window.webContents.on("render-process-gone", (_event, details) => {
        errors.push(details.reason);
      });
      if (!smoke || process.argv.includes("--smoke-tray"))
        trayLifecycle = require("./tray-lifecycle.cjs").installTrayLifecycle({
          app,
          window,
          Tray,
          Menu,
          service: { runner: service.runner, close: closeAfterRenderer },
          dialog,
          icon: path.join(__dirname, "../dist/twin-stars.ico"),
          isClosing: () => closing,
          setClosing: (value) => {
            closing = value;
          },
        });
      else
        window.on("close", (event) => {
          if (!closing) {
            event.preventDefault();
            closing = true;
            void service
              .close()
              .then(() => app.quit())
              .catch((error) => {
                closing = false;
                dialog.showErrorBox("保存未完成", error.message);
              });
          }
        });
      await window.loadURL("twin-stars://studio/");
      if (smoke)
        await require("./workflow-smoke.cjs").run({
          window,
          service,
          output,
          app,
          errors,
          trayLifecycle,
        });
      else if (updates.state.autoCheck && app.isPackaged)
        setTimeout(() => void updates.check(), 6000).unref();
    })
    .catch(async (error) => {
      await fs.mkdir(output, { recursive: true });
      await fs.writeFile(
        path.join(output, "startup-error.txt"),
        error.stack || error.message,
      );
      if (!smoke) dialog.showErrorBox("启动失败", error.message);
      app.exit(1);
    });
  app.on("window-all-closed", () => {
    if (smoke || closing) app.quit();
  });
  app.on("before-quit", (event) => {
    if (service && !closing) {
      event.preventDefault();
      closing = true;
      void closeAfterRenderer()
        .then(() => app.quit())
        .catch((error) => {
          closing = false;
          trayLifecycle?.show();
          dialog.showErrorBox("保存未完成", error.message);
        });
    }
  });
}
