// Isolated desktop UI regression: pnpm exec electron scripts/asset-library-smoke.cjs
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build-cache", "asset-library-smoke");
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
  await textButton(action, `document.querySelector('details[open]')`);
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
  console.error("Asset library smoke timed out");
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
    await window.loadURL("http://127.0.0.1:5190/?qa=asset-library-smoke");
    await waitFor(`document.querySelectorAll('button').length > 10`);
    await evaluate(`(async()=>{
      const {initialState,makeProject}=await import('/src/data.ts');
      const {saveWorkspace}=await import('/src/storage.ts');
      const s=initialState(), a=makeProject('产品 A','set',true), b=makeProject('产品 B','quick');
      a.id='source';a.mode='workbench';a.tasks=[];a.messages=[];a.nodes=[];a.edges=[];a.autoRunPaused=true;
      a.assets=a.assets.slice(0,2);a.assets[0].name='A 产品图';a.assets[1].name='A 细节图';
      b.id='target';b.mode='canvas';b.assets=[];b.tasks=[];b.messages=[];b.autoRunPaused=true;
      s.projects=[a,b];s.activeMode='workbench';s.activeProjectId=a.id;s.view='assets';s.models=[];
      await saveWorkspace(s);
    })()`);
    window.reload();
    await waitFor(
      `document.querySelectorAll('.library-project-card').length===2`,
    );
    await screenshot("project-categories");
    assert(
      await evaluate(
        `Array.from(document.querySelectorAll('.library-project-cover img')).every(img => img.getBoundingClientRect().bottom <= img.parentElement.getBoundingClientRect().bottom + 1)`,
      ),
    );
    await textButton(
      "产品 A",
      `document.querySelector('.library-project-grid')`,
    );
    await waitFor(
      `document.querySelectorAll('.asset-library-card').length===2`,
    );
    await click('[aria-label="收藏素材 A 产品图 到资产库"]');
    assert.equal((await state()).sharedAssets.length, 1);
    assert(
      await evaluate(
        `document.querySelector('[aria-label="收藏素材 A 产品图 到资产库"]').disabled`,
      ),
    );
    await screenshot("project-materials");
    await evaluate(`document.querySelector('.library-page').scrollTop=10000`);
    await screenshot("project-material-actions");
    checks.push("项目分类、项目隔离、收藏与去重");
    await textButton(
      "资产库",
      `document.querySelector('[aria-label="素材库分类"]')`,
    );
    await waitFor(
      `document.querySelectorAll('.asset-library-card').length===1`,
    );
    await screenshot("shared-assets");
    await textButton("添加到项目");
    await waitFor(`!!document.querySelector('.asset-reuse-dialog[open]')`);
    await evaluate(
      `(()=>{const select=document.querySelector('[aria-label="目标项目"]');select.value='target';select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await screenshot("reuse-dialog");
    await textButton("确认添加");
    let saved = await state();
    assert.equal(saved.projects[0].assets.length, 2);
    assert.equal(saved.projects[1].assets.length, 1);
    assert.notEqual(saved.projects[1].assets[0].id, saved.sharedAssets[0].id);
    checks.push("工作台图片复用到独立画布项目");
    await manage("公共资产 A 产品图", "归档");
    await tab("已归档");
    assert.equal(
      (await state()).sharedAssets.filter((a) => a.archivedAt).length,
      1,
    );
    await manage("公共资产 A 产品图", "恢复到使用中");
    await tab("使用中");
    await manage("公共资产 A 产品图", "移到回收站");
    await tab("回收站");
    await manage("公共资产 A 产品图", "彻底删除");
    await confirm("取消");
    assert.equal((await state()).sharedAssets.length, 1);
    await manage("公共资产 A 产品图", "彻底删除");
    await confirm();
    assert.equal((await state()).sharedAssets.length, 0);
    assert.equal((await state()).projects[1].assets.length, 1);
    checks.push("公共资产归档、恢复、取消删除、彻底删除及副本保留");
    await tab("使用中");
    await evaluate(
      `(async()=>{const blob=await fetch('/images/chair.jpg').then(r=>r.blob());const transfer=new DataTransfer();transfer.items.add(new File([blob],'直接导入.jpg',{type:'image/jpeg'}));const input=document.querySelector('.library-page input[type="file"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await waitFor(
      `!!document.querySelector('summary[aria-label="管理公共资产 直接导入.jpg"]')`,
    );
    await flush();
    window.reload();
    await waitFor(
      `document.querySelectorAll('.library-project-card').length===2`,
    );
    await textButton(
      "产品 B",
      `document.querySelector('.library-project-grid')`,
    );
    await waitFor(
      `document.querySelectorAll('.asset-library-card').length===1`,
    );
    assert.equal(
      await evaluate(
        `document.querySelector('.asset-library-card h3').textContent`,
      ),
      "A 产品图",
    );
    assert.equal((await state()).activeMode, "canvas");
    await textButton(
      "资产库",
      `document.querySelector('[aria-label="素材库分类"]')`,
    );
    assert.equal((await state()).sharedAssets[0].name, "直接导入.jpg");
    checks.push("直接导入、重启保存与目标项目素材验证");
    await flush();
    await evaluate(
      `(async()=>{const m=await import('/src/storage.ts');const s=await m.loadWorkspace();const image=s.sharedAssets[0];s.sharedAssets=Array.from({length:121},(_,i)=>({...image,id:'shared-'+i,name:'公共图片 '+i}));s.projects[1].assets=Array.from({length:121},(_,i)=>({...image,id:'material-'+i}));await m.saveWorkspace(s);})()`,
    );
    window.reload();
    await waitFor(
      `document.querySelectorAll('.library-project-card').length===2`,
    );
    await textButton(
      "产品 B",
      `document.querySelector('.library-project-grid')`,
    );
    await waitFor(
      `document.querySelectorAll('.asset-library-card').length===60`,
    );
    await textButton("加载更多");
    assert.equal(
      await evaluate(`document.querySelectorAll('.asset-library-card').length`),
      120,
    );
    await textButton(
      "资产库",
      `document.querySelector('[aria-label="素材库分类"]')`,
    );
    await waitFor(
      `document.querySelectorAll('.asset-library-card').length===60`,
    );
    await textButton("加载更多");
    assert.equal(
      await evaluate(`document.querySelectorAll('.asset-library-card').length`),
      120,
    );
    await textButton("加载更多");
    assert.equal(
      await evaluate(`document.querySelectorAll('.asset-library-card').length`),
      121,
    );
    assert(
      await evaluate(
        `Array.from(document.querySelectorAll('.asset-library-card img')).every(img=>img.loading==='lazy' && img.decoding==='async')`,
      ),
    );
    checks.push("121 张素材与公共资产分批显示、按需加载");
    await flush();
    await evaluate(
      `(async()=>{const m=await import('/src/storage.ts');const s=await m.loadWorkspace();s.projects=[];s.activeProjectId='';await m.saveWorkspace(s);})()`,
    );
    window.reload();
    await waitFor(`!!document.querySelector('.library-sections')`);
    await textButton(
      "资产库",
      `document.querySelector('[aria-label="素材库分类"]')`,
    );
    await textButton("添加到项目");
    assert(
      await evaluate(
        `document.querySelector('.asset-reuse-dialog button[type="submit"]').disabled`,
      ),
    );
    checks.push("没有项目时仍能打开公共库，禁止无目标复用");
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
