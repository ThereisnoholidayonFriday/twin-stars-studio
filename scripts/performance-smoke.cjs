// Run with: pnpm exec electron scripts/performance-smoke.cjs
// Uses an isolated profile and QA database; never opens a user's project.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build-cache", "performance-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let server;
let window;
const errors = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const evaluate = (source) => window.webContents.executeJavaScript(source);
async function waitFor(source) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await evaluate(source)) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${source}`);
}
async function flush() {
  await evaluate(`new Promise((resolve, reject) => window.dispatchEvent(
    new CustomEvent('studio:flush-workspace', { detail: { resolve, reject } })))`);
}
async function waitForCanvas() {
  await waitFor(`(() => {
    const nodes = document.querySelectorAll('.react-flow__node');
    const image = document.querySelector('[data-id="perf-0"] img');
    return nodes.length === 300 && [...nodes].every(node => getComputedStyle(node).visibility === 'visible')
      && image?.complete && image.naturalWidth > 0;
  })()`);
  await delay(300);
}
async function savedPosition() {
  return evaluate(`(async () => {
    const { loadWorkspace } = await import('/src/storage.ts');
    return (await loadWorkspace()).projects[0].nodes.find(n => n.id === 'perf-0').position;
  })()`);
}
const timeout = setTimeout(() => {
  console.error("Performance smoke timed out");
  app.exit(1);
}, 120000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5189, strictPort: true },
    });
    await server.listen();
    window = new BrowserWindow({
      width: 1440,
      height: 1000,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    window.webContents.on("console-message", (event) => {
      if (event.level === "error") errors.push(event.message);
    });
    window.webContents.on("render-process-gone", (_event, details) =>
      errors.push(JSON.stringify(details)),
    );
    await window.loadURL("http://127.0.0.1:5189/?qa=performance-smoke");
    await waitFor(
      `!!document.querySelector('.app-shell') || document.querySelectorAll('button').length > 10`,
    );
    await evaluate(`(async () => {
    const { initialState, makeProject } = await import('/src/data.ts');
    const { saveWorkspace } = await import('/src/storage.ts');
    const state = initialState();
    const project = makeProject('Performance QA', 'quick');
    project.mode = 'canvas';
    project.viewport = { x: 50, y: 50, zoom: 0.7 };
    project.nodes = Array.from({length: 300}, (_, i) => ({
      id: 'perf-' + i, type: 'studio', position: { x: (i % 20) * 380, y: Math.floor(i / 20) * 500 },
      data: {kind: 'image', label: 'QA image ' + i, url: '/images/chair.jpg', width: 1400, height: 2103}
    }));
    project.edges = [];
    state.projects = [project]; state.models = [];
    state.view = 'canvas'; state.activeMode = 'canvas'; state.activeProjectId = project.id;
    state.lastProjectByMode = {canvas: project.id};
    await saveWorkspace(state);
  })()`);
    await window.reload();
    await waitForCanvas();
    await delay(500);
    const start = await evaluate(`(() => {
    const rect = document.querySelector('[data-id="perf-0"] img').getBoundingClientRect();
    return {x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + 70)};
  })()`);
    await evaluate(`(() => {
    window.qaLongTasks = [];
    new PerformanceObserver(list => window.qaLongTasks.push(...list.getEntries().map(e => e.duration))).observe({type:'longtask'});
  })()`);
    window.webContents.sendInputEvent({
      type: "mouseDown",
      ...start,
      button: "left",
      clickCount: 1,
    });
    for (let step = 1; step <= 30; step++) {
      window.webContents.sendInputEvent({
        type: "mouseMove",
        x: start.x + step * 3,
        y: start.y + step,
        button: "left",
        modifiers: ["leftButtonDown"],
      });
      await delay(16);
    }
    window.webContents.sendInputEvent({
      type: "mouseUp",
      x: start.x + 90,
      y: start.y + 30,
      button: "left",
      clickCount: 1,
    });
    await delay(150);
    await flush();
    const moved = await savedPosition();
    assert(
      moved.x > 50 && moved.y > 10,
      `Drag did not update position: ${JSON.stringify(moved)}`,
    );
    const longTasks = await evaluate("window.qaLongTasks");
    window.webContents.sendInputEvent({
      type: "keyDown",
      keyCode: "z",
      modifiers: ["control"],
    });
    window.webContents.sendInputEvent({
      type: "keyUp",
      keyCode: "z",
      modifiers: ["control"],
    });
    await delay(150);
    await flush();
    assert.deepEqual(await savedPosition(), { x: 0, y: 0 });
    window.webContents.sendInputEvent({
      type: "keyDown",
      keyCode: "z",
      modifiers: ["control", "shift"],
    });
    window.webContents.sendInputEvent({
      type: "keyUp",
      keyCode: "z",
      modifiers: ["control", "shift"],
    });
    await delay(150);
    await flush();
    assert.deepEqual(await savedPosition(), moved);
    await window.reload();
    await waitForCanvas();
    assert.deepEqual(await savedPosition(), moved);
    assert.equal(
      await evaluate(`!!document.querySelector('.error-screen')`),
      false,
    );
    assert.deepEqual(errors, []);
    const screenshot = await window.webContents.capturePage();
    await fs.writeFile(path.join(output, "canvas.png"), screenshot.toPNG());
    const report = {
      ok: true,
      nodes: 300,
      dragEvents: 30,
      moved,
      undo: true,
      redo: true,
      reload: true,
      errors,
      dragLongTasks: longTasks,
      note: "Hidden development Electron window, software rendering; not a production FPS benchmark.",
    };
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    clearTimeout(timeout);
    await server.close();
    app.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify({ ok: false, error: String(error), errors }, null, 2),
    );
    clearTimeout(timeout);
    await server?.close();
    app.exit(1);
  });
