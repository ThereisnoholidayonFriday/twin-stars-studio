const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  protocol,
  session,
  safeStorage,
  Tray,
  autoUpdater: nativeUpdater,
  shell,
  clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");

const traySmoke = process.argv.includes("--tray-smoke");
const verifySkillRuntime = process.argv.includes('--verify-skill-runtime');
const smoke = process.argv.includes("--smoke-test") || traySmoke || verifySkillRuntime;
if (smoke) app.disableHardwareAcceleration();
const smokeArg = process.argv.find((value) =>
  value.startsWith("--smoke-output="),
);
const smokeRoot = smokeArg
  ? path.resolve(smokeArg.slice("--smoke-output=".length))
  : path.join(app.getPath("temp"), "twin-stars-smoke");
const skillBeta = app.getVersion().includes('-beta');
app.setName(skillBeta ? 'Twin Stars Studio Beta' : 'Twin Stars Studio');
const profilePath = smoke
  ? path.join(smokeRoot, "profile")
  : path.join(app.getPath('appData'), skillBeta ? 'Twin Stars Studio Beta' : 'Twin Stars Studio');
require("node:fs").mkdirSync(profilePath, { recursive: true });
app.setPath("userData", profilePath);
protocol.registerSchemesAsPrivileged([
  {
    scheme: "twin-stars",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow;
let background;
let workspaceLifecycle;
const errors = [];
let smokeTimer;
let smokeImage;
let smokeFinishing = false;
async function finishSmoke(report, code) {
  if (smokeFinishing) return;
  smokeFinishing = true;
  clearTimeout(smokeTimer);
  await fs.mkdir(smokeRoot, { recursive: true });
  if (mainWindow && !mainWindow.isDestroyed()) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    try {
      const screenshot =
        smokeImage ||
        (await Promise.race([
          mainWindow.webContents.capturePage(),
          new Promise((_resolve, reject) =>
            setTimeout(() => reject(new Error("screenshot timeout")), 3000),
          ),
        ]));
      await fs.writeFile(
        path.join(smokeRoot, "desktop-smoke.png"),
        screenshot.toPNG(),
      );
    } catch {
      errors.push("screenshot unavailable");
    }
  }
  await fs.writeFile(
    path.join(smokeRoot, "report.json"),
    JSON.stringify(
      {
        ...report,
        appVersion: app.getVersion(),
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        packaged: app.isPackaged,
        errors,
      },
      null,
      2,
    ),
  );
  app.exit(code);
}

const hasInstanceLock = smoke || app.requestSingleInstanceLock();
if (!hasInstanceLock || (!smoke && process.argv.includes("--quit"))) app.quit();
else {
  const diagnostics = require('./crash-diagnostics.cjs').createCrashDiagnostics({ profile: profilePath, version: app.getVersion(), app });
  try {
    const crashPath = path.join(profilePath, 'diagnostics', 'crash-dumps');
    require('node:fs').mkdirSync(crashPath, { recursive: true });
    app.setPath('crashDumps', crashPath);
    require('electron').crashReporter.start({ uploadToServer: false, compress: true });
  } catch (error) { diagnostics.record('crash-reporter-unavailable', error); }
  app.on("second-instance", (_event, argv) => {
    if (argv.includes("--quit")) {
      diagnostics.record('quit-command');
      app.quit();
      return;
    }
    if (background) {
      background.show();
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      if (verifySkillRuntime) {
        const timeout = setTimeout(async () => {
          await fs.mkdir(smokeRoot, { recursive: true });
          const stage = await fs.readFile(path.join(smokeRoot, 'runtime-progress.txt'), 'utf8').catch(() => 'starting');
          await fs.writeFile(path.join(smokeRoot, 'runtime-report.json'), JSON.stringify({ ok: false, error: `Runtime verification timed out: ${stage}` }, null, 2));
          app.exit(1);
        }, 180000);
        try { console.log(JSON.stringify(await require('./runtime-verification.cjs').verifyRuntime(smokeRoot, profilePath))); app.exit(0); }
        catch (error) { await fs.mkdir(smokeRoot, { recursive: true }); await fs.writeFile(path.join(smokeRoot, 'runtime-report.json'), JSON.stringify({ ok: false, error: error.stack }, null, 2)); app.exit(1); }
        finally { clearTimeout(timeout); }
        return;
      }
      const { APP_URL, desktopHandler, isAppUrl, canOpenExternal } =
        await import(pathToFileURL(path.join(__dirname, "protocol.mjs")).href);
      const { forwardModel } = await import(
        pathToFileURL(path.join(__dirname, "../server/modelBridge.mjs")).href
      );
      const recordCall = require("./model-call-log.cjs").createModelCallLog(
        profilePath,
      );
      protocol.handle(
        "twin-stars",
        desktopHandler(path.join(app.getAppPath(), "dist"), {
          callModel: async (...args) => {
            const result = await forwardModel(...args);
            await recordCall(result);
            return result;
          },
        }),
      );
      session.defaultSession.setPermissionRequestHandler(
        (_webContents, _permission, callback) => callback(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      const openExternal = (url) => {
        if (canOpenExternal(url)) void shell.openExternal(url);
      };
      const menu = Menu.buildFromTemplate([
        {
          label: "文件",
          submenu: [
            { label: "隐藏到系统托盘", click: () => mainWindow?.close() },
            { role: "quit", label: "退出" },
          ],
        },
        {
          label: "视图",
          submenu: [
            { label: "重新载入", accelerator: "CmdOrCtrl+R", click: () => void workspaceLifecycle?.reload() },
            { role: "resetZoom", label: "实际大小" },
            { role: "zoomIn", label: "放大界面" },
            { role: "zoomOut", label: "缩小界面" },
            { role: "togglefullscreen", label: "全屏" },
          ],
        },
        {
          label: "帮助",
          submenu: [
            {
              label: "关于 Twin Stars Studio",
              click: () =>
                dialog.showMessageBox(mainWindow, {
                  type: "info",
                  title: "Twin Stars Studio",
                  message: `Twin Stars Studio ${app.getVersion()} · 安装测试版`,
                  detail:
                    "项目和素材保存在本机。已接入的 AI 功能使用你配置的模型服务；未接入项在界面中注明。\n迁移网页项目：先在网页导出备份，再在桌面版工作空间导入。",
                }),
            },
          ],
        },
      ]);
      Menu.setApplicationMenu(menu);
      mainWindow = new BrowserWindow({
        width: 1440,
        height: 960,
        minWidth: 1024,
        minHeight: 700,
        show: false,
        backgroundColor: "#f9f9f9",
        title: "Twin Stars Studio",
        icon: path.join(app.getAppPath(), "dist", "twin-stars.ico"),
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          spellcheck: false,
          backgroundThrottling: false,
          offscreen: smoke && !traySmoke,
          additionalArguments: smoke ? ["--studio-smoke"] : [],
        },
      });
      mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        openExternal(url);
        return { action: "deny" };
      });
      if (!smoke || traySmoke) {
        try {
          background = require("./background.cjs").createBackgroundController({
            app,
            window: mainWindow,
            Tray,
            Menu,
            nativeUpdater,
            icon: path.join(app.getAppPath(), "dist", "twin-stars.ico"),
          });
        } catch {
          errors.push("tray unavailable");
          if (!smoke)
            void dialog.showMessageBox(mainWindow, {
              type: "info",
              message: "系统托盘暂时不可用，关闭窗口将退出软件。",
            });
        }
      }
      const { autoUpdater } = require("electron-updater");
      ipcMain.handle("studio:clipboard:write-text", (event, value) => {
        if (
          event.sender !== mainWindow.webContents ||
          event.senderFrame !== mainWindow.webContents.mainFrame ||
          !isAppUrl(event.senderFrame.url) ||
          typeof value !== "string" ||
          value.length > 2000000
        )
          throw new Error("不允许的复制请求");
        clipboard.writeText(value);
        return { ok: true };
      });
      const webReader = require("./web-reader.cjs").createWebReader({
        BrowserWindow,
        session,
      });
      for (const action of ["tool", "cancel"])
        ipcMain.handle(`studio:web:${action}`, async (event, value) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("不允许的网页请求");
          try {
            if (action === "cancel") {
              webReader.cancel(value);
              return { ok: true };
            }
            return await webReader.tool(value?.id, value?.input);
          } catch (error) {
            return { ok: false, error: error.message || "网页读取失败" };
          }
        });
      const folderReader = require("./folder-service.cjs").createFolderService(
        profilePath,
      );

      for (const action of ["choose", "tool", "manage"])
        ipcMain.handle(`studio:folder:${action}`, async (event, value) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("不允许的文件夹请求");
          try {
            if (action === "tool")
              return {
                ok: true,
                ...(await folderReader.tool(
                  value?.folderId,
                  value?.input,
                  value?.scope,
                )),
              };
            if (action === "manage")
              return {
                ok: true,
                ...(await folderReader.manage(value?.folderId, value?.input)),
              };
            let selected =
              typeof (value?.initialPath ?? value) === "string" &&
              path.isAbsolute(value?.initialPath ?? value)
                ? (value?.initialPath ?? value)
                : undefined;
            if (smoke) selected = path.join(smokeRoot, "material-fixture");
            if (!selected) {
              const choice = await dialog.showOpenDialog(mainWindow, {
                title: "关联对话要读取的文件夹",
                properties: ["openDirectory"],
              });
              if (choice.canceled || !choice.filePaths[0])
                return { ok: false, cancelled: true };
              selected = choice.filePaths[0];
            }
            return {
              ok: true,
              folder: await folderReader.grant(selected, value?.scope),
            };
          } catch (error) {
            return { ok: false, error: error.message || "文件夹读取失败" };
          }
        });
      const materials =
        require("./local-materials.cjs").createMaterialLibrary();
      let choosingMaterials = false;
      for (const action of ["choose", "read"]) {
        ipcMain.handle(`studio:materials:${action}`, async (event, value) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("不允许的资料读取请求");
          try {
            if (action === "read")
              return {
                ok: true,
                ...(await materials.read(value?.session, value?.id)),
              };
            if (smoke) {
              const fixtureRoot = path.join(smokeRoot, "material-fixture");
              await fs.mkdir(fixtureRoot, { recursive: true });
              await fs.writeFile(
                path.join(fixtureRoot, "reading.txt"),
                "fixture material text",
              );
              const sharp = require("sharp");
              await sharp({
                create: {
                  width: 30,
                  height: 20,
                  channels: 3,
                  background: "#abc",
                },
              })
                .png()
                .toFile(path.join(fixtureRoot, "reading.png"));
              await fs.writeFile(
                path.join(fixtureRoot, "document.pdf"),
                require("./document-fixture.cjs").pdfFixture({ scan: true }),
              );
              return { ok: true, ...(await materials.scan(fixtureRoot)) };
            }
            if (choosingMaterials)
              return { ok: false, error: "请先完成当前文件夹选择。" };
            choosingMaterials = true;
            try {
              const selected = await dialog.showOpenDialog(mainWindow, {
                title: "选择要读取的资料文件夹",
                properties: ["openDirectory"],
                ...(typeof value === "string" &&
                value.length < 4096 &&
                path.isAbsolute(value)
                  ? { defaultPath: value }
                  : {}),
              });
              if (selected.canceled || !selected.filePaths[0])
                return { ok: false, cancelled: true };
              return {
                ok: true,
                ...(await materials.scan(selected.filePaths[0])),
              };
            } finally {
              choosingMaterials = false;
            }
          } catch (error) {
            return { ok: false, error: error.message || "本地资料读取失败。" };
          }
        });
      }
      const { createCredentialStore } = require("./model-credentials.cjs");
      const credentials = createCredentialStore(profilePath, safeStorage);
      const studioServices = require('./studio-services.cjs').createStudioServices({
        profile: profilePath, folders: folderReader, web: webReader, credentials,
        runnerFactory: require('./agent-process.cjs').createAgentProcess,
        dialog, window: mainWindow, shell,
        notify: (value) => { if (!mainWindow.isDestroyed()) mainWindow.webContents.send('studio:services:event', value); },
      });
      const {createWorkspaceLifecycle,flushRendererWorkspace}=require('./workspace-lifecycle.cjs');
      workspaceLifecycle=createWorkspaceLifecycle({
        flush:()=>smoke?Promise.resolve():flushRendererWorkspace(mainWindow),
        lock:()=>{if(!mainWindow.isDestroyed())mainWindow.setEnabled(false);},
        unlock:()=>{if(!mainWindow.isDestroyed())mainWindow.setEnabled(true);},
        shutdown:async()=>{await studioServices.close().catch(error=>errors.push('agent shutdown: '+error.message));await folderReader.close().catch(error=>errors.push('folder shutdown: '+error.message));},
        quit:()=>app.quit(),
        reload:()=>mainWindow.webContents.reload(),
        onFailure:async(error,action)=>{background?.cancelQuit?.();errors.push('workspace '+action+': '+error.message);if(!mainWindow.isDestroyed()){mainWindow.setEnabled(true);await dialog.showMessageBox(mainWindow,{type:'error',title:'最后编辑尚未确认保存',message:'未执行'+(action==='quit'?'退出':'重新载入')+'，当前窗口与任务已保留。',detail:error.message+'\n请重试保存或导出备份后再操作。',buttons:['保留窗口']});}},
      });
      app.on('before-quit',event=>{void workspaceLifecycle.beforeQuit(event);});
      mainWindow.webContents.on('before-input-event',(event,input)=>{
        if(input.type==='keyDown'&&(input.key==='F5'||(input.control||input.meta)&&input.key.toLowerCase()==='r')){event.preventDefault();void workspaceLifecycle.reload();}
      });
      ipcMain.handle('studio:services:call', async (event, request) => {
        if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || !isAppUrl(event.senderFrame.url)) throw new Error('不允许的软件工具请求');
        try { return { ok: true, data: await studioServices.call(request?.action, request?.input) }; }
        catch (error) { return { ok: false, error: error.message || '软件工具执行失败' }; }
      });
      if (!smoke) void studioServices.recover().catch(error => errors.push('skill recovery: ' + error.message));
      for (const action of ["list", "save", "remove"]) {
        ipcMain.handle(`studio:credentials:${action}`, async (event, value) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("不允许的密钥请求");
          try {
            const entries = await credentials[action](value);
            return { ok: true, ...(action === "list" ? { entries } : {}) };
          } catch (error) {
            return {
              ok: false,
              error:
                error.message?.startsWith("本机") ||
                error.message?.startsWith("密钥") ||
                error.message?.startsWith("系统")
                  ? error.message
                  : "密钥操作失败，请检查配置或稍后重试。",
            };
          }
        });
      }
      const { saveImageFile, readImageSource, validateImageDimensions } = require("./image-files.cjs");
      let imageCacheTail = Promise.resolve(), imageCachePending = 0;
      ipcMain.handle("studio:images:cache", async (event, source) => {
        if (
          event.sender !== mainWindow.webContents ||
          event.senderFrame !== mainWindow.webContents.mainFrame ||
          !isAppUrl(event.senderFrame.url)
        )
          throw new Error("不允许的图片读取请求");
        if (imageCachePending >= 4) return { error: '图片缓存任务较多，请等待当前图片保存后重试。' };
        imageCachePending++;
        const previousCache = imageCacheTail;
        let releaseCache;
        imageCacheTail = new Promise(resolve => { releaseCache = resolve; });
        await previousCache;
        try {
          const { bytes, extension } = await readImageSource(source);
          await validateImageDimensions(bytes);
          return {
            source: `data:image/${extension === "jpg" ? "jpeg" : extension};base64,${bytes.toString("base64")}`,
          };
        } catch (error) {
          return {
            error: `无法保存原图到项目：${String(error.message || '图片无效或链接已过期')}`,
          };
        } finally { imageCachePending--; releaseCache(); }
      });
      let savingImage = false;
      ipcMain.handle("studio:images:save", async (event, value) => {
        if (
          event.sender !== mainWindow.webContents ||
          event.senderFrame !== mainWindow.webContents.mainFrame ||
          !isAppUrl(event.senderFrame.url)
        )
          throw new Error("不允许的图片保存请求");
        if (savingImage)
          return { status: "error", error: "请先完成当前图片的保存。" };
        savingImage = true;
        try {
          return await saveImageFile(value, {
            downloadsPath: app.getPath("downloads"),
            choosePath: (options) => dialog.showSaveDialog(mainWindow, options),
          });
        } catch (error) {
          return {
            status: "error",
            error: error instanceof Error ? error.message : "图片保存失败。",
          };
        } finally {
          savingImage = false;
        }
      });
      const { UpdateService } = require("./update-service.cjs");
      const preferencesPath = path.join(profilePath, "update-preferences.json");
      let updatePreferences = { autoCheck: true };
      try {
        const value = JSON.parse(await fs.readFile(preferencesPath, "utf8"));
        if (typeof value.autoCheck === "boolean")
          updatePreferences = { autoCheck: value.autoCheck };
      } catch {}
      const updates = new UpdateService(autoUpdater, {
        version: app.getVersion(),
        enabled: app.isPackaged && !smoke && !skillBeta,
        autoCheck: updatePreferences.autoCheck,
        savePreferences: (value) =>
          fs.writeFile(preferencesPath, JSON.stringify(value)),
      });
      updates.on("state", (value) => {
        if (!mainWindow.isDestroyed())
          mainWindow.webContents.send("studio:updates:changed", value);
      });
      const updateIpc = (name, callback) =>
        ipcMain.handle(`studio:updates:${name}`, (event, value) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            throw new Error("不允许的更新请求");
          return callback(value);
        });
      updateIpc("state", () => updates.snapshot());
      updateIpc("check", () => updates.check());
      updateIpc("download", () => updates.download());
      updateIpc("preferences", (value) => updates.preferences(value));
      updateIpc("install", () => updates.install());
      if (!smoke && app.isPackaged && !skillBeta) {
        const firstCheck = setTimeout(() => {
          if (updates.state.autoCheck) void updates.check();
        }, 6000);
        const checks = setInterval(
          () => {
            if (updates.state.autoCheck) void updates.check();
          },
          15 * 60 * 1000,
        );
        app.on("will-quit", () => {
          clearTimeout(firstCheck);
          clearInterval(checks);
        });
      }
      mainWindow.webContents.on("will-navigate", (event, url) => {
        if (!isAppUrl(url)) {
          event.preventDefault();
          openExternal(url);
        }
      });
      mainWindow.webContents.on("will-attach-webview", (event) =>
        event.preventDefault(),
      );
      const recoverRenderer = require('./renderer-recovery.cjs').createRendererRecovery({
        ask: options => dialog.showMessageBox(mainWindow, options),
        alive: () => !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed(),
        reload: () => mainWindow.webContents.reload(), report: error => errors.push('recovery:' + error.message),
      });
      mainWindow.webContents.on("render-process-gone", (_event, details) => {
        diagnostics.record('renderer-process-gone', details);
        errors.push(`renderer:${details.reason}`);
        if (smoke) void finishSmoke({ ok: false }, 1);
        else if (!['clean-exit', 'killed'].includes(details.reason)) void recoverRenderer(details);
      });
      mainWindow.on('unresponsive', () => diagnostics.record('window-unresponsive'));
      mainWindow.on('responsive', () => diagnostics.record('window-responsive'));
      mainWindow.webContents.on(
        "did-fail-load",
        (_event, code, description, _url, isMainFrame) => {
          if (isMainFrame && code !== -3)
            errors.push(`load:${code}:${description}`);
        },
      );
      mainWindow.webContents.on("console-message", (details) => {
        if (details.level === "error")
          errors.push(String(details.message).slice(0, 300));
      });
      if (smoke) {
        mainWindow.webContents.on("paint", (_event, _dirty, image) => {
          smokeImage = image;
        });
        smokeTimer = setTimeout(
          () =>
            void finishSmoke(
              { ok: false, error: "renderer readiness timeout" },
              1,
            ),
          30000,
        );
        ipcMain.once("studio:smoke-ready", async (event, report) => {
          if (
            event.sender !== mainWindow.webContents ||
            event.senderFrame !== mainWindow.webContents.mainFrame ||
            !isAppUrl(event.senderFrame.url)
          )
            return;
          let backgroundClosePassed = !traySmoke;
          let backgroundTimerPassed = !traySmoke;
          let backgroundRestorePassed = !traySmoke;
          if (traySmoke && background?.isAvailable()) {
            // Exercise the normal visible -> close -> hidden -> restored lifecycle.
            // Windows applies the test process's SW_HIDE to its first show call.
            mainWindow.show();
            await new Promise((resolve) => setTimeout(resolve, 100));
            mainWindow.close();
            backgroundClosePassed =
              !mainWindow.isDestroyed() && !mainWindow.isVisible();
            if (backgroundClosePassed) {
              backgroundTimerPassed =
                await mainWindow.webContents.executeJavaScript(
                  "new Promise(resolve => setTimeout(() => resolve(true), 150))",
                );
              background.show();
              await new Promise((resolve) => setTimeout(resolve, 250));
              backgroundRestorePassed =
                mainWindow.isVisible() && !mainWindow.isDestroyed();
            }
          }
          const ok =
            backgroundClosePassed &&
            backgroundTimerPassed &&
            backgroundRestorePassed &&
            !!report.hasWorkspace &&
            !!report.hasCanvas &&
            !!report.indexedDBAvailable &&
            !!report.hermesBridgeAvailable &&
            !!report.modelBridgeAvailable &&
            !!report.imageSaveBridgeAvailable &&
            !!report.imageCacheBridgeAvailable &&
            !!report.credentialBridgeAvailable &&
            !!report.materialBridgeAvailable &&
            !!report.materialUiPassed &&
            !!report.folderReadBridgeAvailable &&
            !!report.documentReadBridgeAvailable &&
            !!report.semanticReadBridgeAvailable &&
            !!report.folderLinkUiPassed &&
            report.buttons > 10;
          await finishSmoke(
            {
              ok,
              title: String(report.title),
              buttons: Number(report.buttons),
              hasWorkspace: !!report.hasWorkspace,
              hasCanvas: !!report.hasCanvas,
              indexedDBAvailable: !!report.indexedDBAvailable,
              hermesBridgeAvailable: !!report.hermesBridgeAvailable,
              modelBridgeAvailable: !!report.modelBridgeAvailable,
              imageSaveBridgeAvailable: !!report.imageSaveBridgeAvailable,
              imageCacheBridgeAvailable: !!report.imageCacheBridgeAvailable,
              credentialBridgeAvailable: !!report.credentialBridgeAvailable,
              materialBridgeAvailable: !!report.materialBridgeAvailable,
              materialUiPassed: !!report.materialUiPassed,
              folderReadBridgeAvailable: !!report.folderReadBridgeAvailable,
              documentReadBridgeAvailable: !!report.documentReadBridgeAvailable,
              semanticReadBridgeAvailable: !!report.semanticReadBridgeAvailable,
              folderLinkUiPassed: !!report.folderLinkUiPassed,
              materialUiError: report.materialUiError || "",
              credentialsRecoveredAfterRestart:
                !!report.credentialsRecoveredAfterRestart,
              ...(traySmoke
                ? {
                    backgroundClosePassed,
                    backgroundTimerPassed,
                    backgroundRestorePassed,
                  }
                : {}),
              url: mainWindow.webContents.getURL(),
            },
            ok ? 0 : 1,
          );
        });
      }
      mainWindow.once("ready-to-show", () => {
        if (!smoke) mainWindow.show();
      });
      await mainWindow.loadURL(smoke ? `${APP_URL}?qa=desktop-smoke` : APP_URL);
    })
    .catch(async (error) => {
      diagnostics.record('startup-failed', error);
      if (smoke)
        await finishSmoke({ ok: false, error: "desktop startup failed" }, 1);
      else {
        dialog.showErrorBox(
          "Twin Stars Studio 启动失败",
          "请重新安装测试版。如果问题仍然存在，请保留本地项目数据并联系开发者。",
        );
        app.quit();
      }
    });
  app.on("window-all-closed", () => app.quit());
}
