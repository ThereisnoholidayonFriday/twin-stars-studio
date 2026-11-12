// Isolated desktop UI regression: pnpm exec electron scripts/management-smoke.cjs
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build-cache", "management-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let server, window;
const errors = [];
const checks = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const evaluate = (source) => window.webContents.executeJavaScript(source);
async function waitFor(source) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(source)) return;
    await delay(100);
  }
  throw new Error("Timed out: " + source);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(100);
}
async function textButton(text, scope = "document", prefix = false) {
  const match = `Array.from(${scope}.querySelectorAll('button')).find(b => b.textContent.trim().${prefix ? "startsWith" : "includes"}(${JSON.stringify(text)}))`;
  await waitFor(`!!(${match})`);
  await evaluate(`(${match}).click()`);
  await delay(100);
}
async function manage(name, action) {
  await click(`summary[aria-label="管理${name}"]`);
  // Project menus can be portaled to body to avoid clipping in the sidebar.
  const menu = `[aria-label="${name}管理操作"]`;
  await waitFor(`!!document.querySelector(${JSON.stringify(menu)})`);
  await textButton(action, `document.querySelector(${JSON.stringify(menu)})`);
}
async function flush() {
  await evaluate(
    `new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`,
  );
}
async function state() {
  await flush();
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function tab(name) {
  await textButton(
    name,
    `document.querySelector('[aria-label="状态筛选"]')`,
    true,
  );
}
async function confirm(label = "彻底删除") {
  await textButton(label, `document.querySelector('dialog[open]')`);
}
async function screenshot(name) {
  window.webContents.invalidate();
  await delay(350);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await window.webContents.capturePage()).toPNG(),
  );
}
const timeout = setTimeout(() => {
  console.error("Management smoke timed out");
  app.exit(1);
}, 120000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5190, strictPort: true },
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
        offscreen: true,
      },
    });
    window.webContents.on("console-message", (event) => {
      if (event.level === "error") errors.push(event.message);
    });
    await window.loadURL("http://127.0.0.1:5190/?qa=management-smoke");
    await waitFor(`document.querySelectorAll('button').length > 10`);
    await evaluate(`(async()=>{
    const {initialState,makeProject} = await import('/src/data.ts');
    const {saveWorkspace} = await import('/src/storage.ts');
    const state=initialState(), p=makeProject('QA 管理项目','set',true), c=makeProject('QA 画布','quick');
    p.id='qa-project'; p.mode='workbench'; p.autoRunPaused=true; p.nodes=[]; p.edges=[]; p.tasks=[];
    p.assets[0].id='used'; p.assets[0].name='引用图片'; p.assets[1].id='unused'; p.assets[1].name='独立图片';
    p.messages=[{id:'m1',role:'user',text:'QA 用户消息',time:new Date().toISOString(),assetIds:['used']},{id:'m2',role:'assistant',text:'QA 助手消息',time:new Date().toISOString(),delivery:'complete'}];
    p.documents=[{id:'doc',name:'QA 文档.txt',type:'text/plain',size:10,content:'test',status:'parsed'}];
    p.selectedDirections=['D1']; p.designSets=[{id:'set1',directionId:'D1',name:'QA 套图',assetIds:[],styleConfirmed:false}]; p.stage='samples';
    c.id='qa-canvas';c.mode='canvas';c.canvasChat=[{id:'c1',role:'user',content:'QA 画布消息',time:new Date().toISOString()}];
    state.projects=[p,c];state.activeMode='workbench';state.activeProjectId=p.id;state.lastProjectByMode={workbench:p.id,canvas:c.id};state.view='home';state.models=[];
    await saveWorkspace(state);
  })()`);
    window.reload();
    await waitFor(
      `!!document.querySelector('summary[aria-label="管理项目 QA 管理项目"]')`,
    );
    await manage("项目 QA 管理项目", "归档");
    assert((await state()).projects[0].archivedAt);
    assert.equal((await state()).activeProjectId, "");
    await tab("已归档");
    await screenshot("archived-projects");
    await manage("项目 QA 管理项目", "恢复到使用中");
    await tab("使用中");
    await manage("项目 QA 管理项目", "移到回收站");
    await tab("回收站");
    await manage("项目 QA 管理项目", "彻底删除");
    await confirm("取消");
    assert.equal((await state()).projects.length, 2);
    await manage("项目 QA 管理项目", "恢复到使用中");
    await tab("使用中");
    checks.push("项目归档、回收站、恢复及取消彻底删除");
    await click('[title="列表视图"]');
    await screenshot("project-list");
    await textButton("素材库");
    await textButton(
      "QA 管理项目",
      `document.querySelector(".library-project-grid")`,
    );
    await waitFor(`!!document.querySelector('.asset-library-grid')`);
    await manage("素材 独立图片", "归档");
    assert((await state()).projects[0].assets[1].archivedAt);
    await tab("已归档");
    await manage("素材 独立图片", "恢复到使用中");
    await tab("使用中");
    await manage("素材 引用图片", "移到回收站");
    await textButton("设计工作台", `document.querySelector('.mode-switch')`);
    await click('[aria-label="引用引用图片"]');
    assert(
      await evaluate(
        `document.querySelector('.toast')?.textContent.includes('先在素材库恢复')`,
      ),
    );
    await click('[aria-label="将引用图片送入新画布项目"]');
    assert.equal((await state()).projects.length, 2);
    await textButton("素材库");
    await textButton(
      "QA 管理项目",
      `document.querySelector(".library-project-grid")`,
    );
    await tab("回收站");
    await manage("素材 引用图片", "彻底删除");
    await confirm();
    assert.equal((await state()).projects[0].assets.length, 2);
    assert(
      await evaluate(
        `document.querySelector('.toast')?.textContent.includes('引用')`,
      ),
    );
    await manage("素材 引用图片", "恢复到使用中");
    await tab("使用中");
    await manage("素材 独立图片", "移到回收站");
    await tab("回收站");
    await manage("素材 独立图片", "彻底删除");
    await confirm();
    assert.equal((await state()).projects[0].assets.length, 1);
    await tab("使用中");
    checks.push("素材归档恢复、被引用素材保护、未引用素材彻底删除");
    await click('[aria-label="移除 QA 文档.txt"]');
    assert.equal((await state()).projects[0].documents.length, 0);
    await textButton("撤销移除");
    assert.equal((await state()).projects[0].documents.length, 1);
    checks.push("资料删除及撤销");
    await textButton("设计工作台", `document.querySelector('.mode-switch')`);
    await click('[aria-label="删除消息"]');
    assert((await state()).projects[0].messages[0].deletedAt);
    await textButton("已删除消息", "document", true);
    await click('[aria-label="恢复消息"]');
    await textButton("返回对话", "document", true);
    await textButton("清空对话");
    await confirm("清空对话");
    assert((await state()).projects[0].messages.every((m) => m.deletedAt));
    await textButton("已删除消息", "document", true);
    await click('[aria-label="恢复消息"]');
    checks.push("工作台消息删除、清空与恢复");
    await click('[aria-label="展开项目面板"]');
    await click('[aria-label="删除套图 QA 套图"]');
    await confirm("删除套图");
    assert.equal((await state()).projects[0].designSets.length, 0);
    checks.push("套图删除且保留图片");
    await textButton("无限画布", `document.querySelector('.mode-switch')`);
    await waitFor(`!!document.querySelector('.canvas-workspace')`);
    await textButton("画布对话");
    await click('.canvas-assistant-history [aria-label="删除消息"]');
    assert((await state()).projects[1].canvasChat[0].deletedAt);
    await textButton("已删除消息", "document", true);
    await click('.canvas-assistant-history [aria-label="恢复消息"]');
    assert.equal(
      (await state()).projects[1].canvasChat[0].deletedAt,
      undefined,
    );
    checks.push("画布消息删除及恢复");
    await flush();
    window.reload();
    await waitFor(`!!document.querySelector('.canvas-workspace')`);
    const restored = await state();
    assert.equal(restored.projects[0].assets.length, 1);
    assert.equal(restored.projects[0].designSets.length, 0);
    checks.push("刷新后管理状态保存");
    await click('[title="返回工作空间"]');
    await manage("项目 QA 画布", "移到回收站");
    await tab("回收站");
    await manage("项目 QA 画布", "彻底删除");
    await confirm();
    assert.equal((await state()).projects.length, 1);
    checks.push("项目彻底删除及模式隔离");
    assert.deepEqual(errors, []);
    const report = { ok: true, checks, errors };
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
      JSON.stringify(
        { ok: false, error: String(error), checks, errors },
        null,
        2,
      ),
    );
    if (window) await screenshot("failure").catch(() => {});
    clearTimeout(timeout);
    await server?.close();
    app.exit(1);
  });
