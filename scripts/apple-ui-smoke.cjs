// Isolated desktop UI regression: pnpm exec electron scripts/apple-ui-smoke.cjs
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build-cache", "apple-ui-smoke");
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
  console.error("Apple UI smoke timed out");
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
    await window.loadURL("http://127.0.0.1:5190/?qa=apple-ui-smoke");
    await waitFor(`document.querySelectorAll('button').length > 10`);
    await evaluate(String.raw`(async()=>{
      const {initialState,makeProject}=await import('/src/data.ts');
      const {saveWorkspace}=await import('/src/storage.ts');
      const s=initialState(), p=makeProject('户外系列 · 春季上新','set',true), other=makeProject('产品视觉参考','set'), c=makeProject('产品画布','quick',true);
      p.id='qa-ui';p.mode='workbench';p.autoRunPaused=true;p.assets.forEach(a=>a.origin='import');
      p.tasks=[{id:'queue',name:'待制作图片',status:'queued',progress:0,attempts:0}];
      p.linkedFolder={name:'产品资料',path:'D:\\产品资料',token:'qa-folder',linkedAt:new Date().toISOString()};
      p.messages=[{id:'u1',role:'user',text:'帮我整理这组产品素材，先确认产品结构和主图表达方向。',time:'10:30'},
      {id:'a1',role:'assistant',text:'已整理好产品的视觉重点。\n\n建议先用完整产品建立第一印象，再展示材质、开合结构和使用场景。主图保持干净背景，让产品本身成为焦点。\n\n你可以继续补充品牌色，或选一张图片作为视觉参考。',delivery:'complete',latencyMs:4200,time:'10:31'},
      {id:'u2',role:'user',text:'采用浅色背景，保留产品原有比例。',time:'10:32'}];
      other.id='idle';other.mode='workbench';other.tasks=[];other.messages=[];
      c.id='canvas';c.mode='canvas';c.autoRunPaused=true;c.tasks=[];c.messages=[];c.canvasChat=[{id:'cu',role:'user',content:'把产品图整理到同一组。',time:'10:30'},{id:'ca',role:'assistant',content:'可以先选择需要整理的节点，再告诉我如何排列。',time:'10:31'}];
      s.projects=[p,other,c];s.activeMode='workbench';s.activeProjectId=p.id;s.view='workbench';s.models=[];s.lastProjectByMode={workbench:p.id,canvas:c.id};await saveWorkspace(s);
    })()`);
    window.reload();
    await waitFor(`document.querySelectorAll('.wb-message').length===3`);
    window.webContents.sendInputEvent({ type: "mouseMove", x: 5, y: 5 });
    await delay(250);
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector('.wb-message-actions')).opacity`,
      ),
      "0",
    );
    const bounds = await evaluate(
      `(()=>{const r=document.querySelector('[data-message-id="u2"]').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
    );
    window.webContents.sendInputEvent({ type: "mouseMove", ...bounds });
    await delay(200);
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector('[data-message-id="u2"] .wb-message-actions')).opacity`,
      ),
      "1",
    );
    await evaluate(
      `document.querySelector('[data-message-id="u2"] [aria-label="复制消息"]').focus()`,
    );
    window.webContents.sendInputEvent({ type: "mouseMove", x: 5, y: 5 });
    await delay(200);
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector('[data-message-id="u2"] .wb-message-actions')).opacity`,
      ),
      "1",
    );
    await evaluate(`document.activeElement.blur()`);
    await screenshot("workbench");
    const layout = await evaluate(
      `(()=>{const mode=document.querySelector('.wb-composer-mode').getBoundingClientRect(),folder=document.querySelector('.wb-folder-chip').getBoundingClientRect();return {sameRow:Math.abs(mode.y+mode.height/2-folder.y-folder.height/2)<4, user:getComputedStyle(document.querySelector('.wb-user-message .wb-message-text')).backgroundColor,assistant:getComputedStyle(document.querySelector('.wb-message:not(.wb-user-message) .wb-message-text')).backgroundColor}})()`,
    );
    assert(layout.sameRow);
    assert.notEqual(layout.user, layout.assistant);
    assert(
      !(await evaluate(
        `document.querySelector('.wb-composer').textContent.includes('保存资料副本')||document.querySelector('.wb-composer').textContent.includes('引用项目图片')`,
      )),
    );
    await click('[data-message-id="u2"] [aria-label="编辑消息"]');
    assert.equal(
      await evaluate(`document.querySelector('.wb-composer textarea').value`),
      "采用浅色背景，保留产品原有比例。",
    );
    await textButton(
      "取消",
      `document.querySelector('.wb-edit-message-banner')`,
    );
    await click('[data-message-id="u1"] [aria-label="删除消息"]');
    assert((await state()).projects[0].messages[0].deletedAt);
    assert.equal((await state()).projects[0].tasks[0].status, "paused");
    await textButton("已删除消息", "document", true);
    await click('[aria-label="恢复消息"]');
    await textButton("返回对话", "document", true);
    assert.equal((await state()).projects[0].messages[0].deletedAt, undefined);
    await click('summary[aria-label="添加附件"]');
    await textButton("从项目图片选择");
    assert(await evaluate(`!!document.querySelector('.wb-reference-picker')`));
    checks.push(
      "气泡身份、悬停操作、编辑、已暂停任务时删除恢复、附件菜单、单行输入框",
    );
    await click('summary[aria-label="添加附件"]');
    await textButton("从项目图片选择");
    window.setSize(2560, 1440);
    await delay(300);
    await screenshot("workbench-wide");
    window.setSize(1024, 768);
    await delay(300);
    await screenshot("workbench-compact");
    assert(
      await evaluate(
        `document.querySelector('.wb-composer-header').scrollWidth<=document.querySelector('.wb-composer-header').clientWidth+2`,
      ),
    );
    window.setSize(1440, 1000);
    await delay(200);
    await manage("最近项目 产品视觉参考", "归档");
    assert((await state()).projects[1].archivedAt);
    await click('.sidebar .nav-item[title="工作空间"]');
    await tab("已归档");
    await manage("项目 产品视觉参考", "恢复到使用中");
    await tab("使用中");
    await manage("最近项目 产品视觉参考", "移到回收站");
    assert((await state()).projects[1].deletedAt);
    await tab("回收站");
    await manage("项目 产品视觉参考", "恢复到使用中");
    await tab("使用中");
    await screenshot("workspace");
    checks.push("最近项目菜单归档、删除与恢复");
    await click('.sidebar .nav-item[title="素材库"]');
    await screenshot("library");
    await textButton(
      "户外系列",
      `document.querySelector('.library-project-grid')`,
    );
    await textButton("编辑图片");
    await waitFor(`!!document.querySelector('.editor-shell')`);
    await screenshot("image-editor");
    await click('[aria-label="关闭图片编辑器"]');
    await click('.sidebar .nav-item[title="品牌规范"]');
    await screenshot("brand");
    await click('.sidebar .nav-item[title="设置与连接"]');
    await waitFor(`!!document.querySelector('.settings-shell')`);
    await screenshot("settings");
    await textButton("无限画布", `document.querySelector('.mode-switch')`);
    await waitFor(`!!document.querySelector('.canvas-workspace')`);
    await textButton("画布对话");
    await waitFor(`!!document.querySelector('.canvas-assistant')`);
    await screenshot("canvas");
    await click('.canvas-assistant-history [aria-label="删除消息"]');
    assert((await state()).projects[2].canvasChat[0].deletedAt);
    await textButton("已删除消息", "document", true);
    await click('.canvas-assistant-history [aria-label="恢复消息"]');
    assert.equal(
      (await state()).projects[2].canvasChat[0].deletedAt,
      undefined,
    );
    checks.push("全页面视觉检查、画布消息删除恢复");
    await flush();
    window.reload();
    await waitFor(`!!document.querySelector('.canvas-workspace')`);
    assert.equal((await state()).projects[0].messages[0].deletedAt, undefined);
    checks.push("重启保存");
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
