const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "canvas-project-management-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let window, server;
const errors = [],
  checks = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = (s) => window.webContents.executeJavaScript(s);
async function waitFor(s) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(s)) return;
    await delay(100);
  }
  throw new Error("Timed out: " + s);
}
async function click(s) {
  await waitFor(`!!document.querySelector(${JSON.stringify(s)})`);
  await evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);
  await delay(100);
}
async function state() {
  await evaluate(
    `new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`,
  );
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function screenshot(name) {
  window.webContents.invalidate();
  await delay(150);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await window.webContents.capturePage()).toPNG(),
  );
}
async function fill(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await delay(100);
}

async function send(text) {
  await evaluate(
    '(()=>{const e=document.querySelector(".wb-composer textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,' +
      JSON.stringify(text) +
      ');e.dispatchEvent(new Event("input",{bubbles:true}))})()',
  );
  await delay(80);
  await click(".wb-send");
  await waitFor('!document.querySelector("button[aria-label=\\"停止请求\\"]")');
}
const timeout = setTimeout(() => {
  console.error("routing smoke timed out");
  app.exit(1);
}, 90000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5200, strictPort: true },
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
    window.webContents.on("console-message", (e) => {
      if (e.level === "error" && !e.message.startsWith("ResizeObserver loop"))
        errors.push(e.message);
    });
    await window.loadURL('http://127.0.0.1:5200/?qa=canvas-project-management');
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate("(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),a=makeProject('画布项目 A','quick'),b=makeProject('画布项目 B','quick'),w=makeProject('工作台专属项目','set');a.id='a';b.id='b';w.id='w';for(const p of [a,b,w]){p.autoRunPaused=true;p.nodes=[{id:p.id+'-node',type:'studio',position:{x:150,y:60},data:{kind:'prompt',label:p.name,prompt:'项目独立内容'}}];p.edges=[];p.messages=[];p.tasks=[];p.viewport={x:30,y:50,zoom:.8}}s.projects=[a,b,w];s.activeMode='canvas';s.activeProjectId='a';s.view='canvas';s.sidebarCollapsed=false;s.lastProjectByMode={canvas:'a',workbench:'w'};await saveWorkspace(s)})()");
    await window.reload();await waitFor("!!document.querySelector('.view-canvas .canvas')||!!document.querySelector('.canvas-flow-wrap')");
    assert(await evaluate("document.querySelector('.sidebar').textContent.includes('画布项目 A')&&!document.querySelector('.sidebar').textContent.includes('工作台专属项目')"));
    async function btn(label,scope='body',prefix=false){
      const query='Array.from(document.querySelector('+JSON.stringify(scope)+').querySelectorAll("button")).find(b=>b.textContent.trim()'+(prefix?'.startsWith('+JSON.stringify(label)+')':'==='+JSON.stringify(label))+')';
      await waitFor('!!('+query+')');await evaluate('('+query+').click()');await delay(140);
    }
    await click('.recent-nav[title="画布项目 B"]');
    assert.equal((await state()).activeProjectId,'b');
    await click('summary[aria-label="管理最近项目 画布项目 B"]');
    await btn('重命名','.sidebar .lifecycle-menu[open]');
    await fill('.project-rename-dialog input','画布项目 B · 更新');
    await btn('保存','.project-rename-dialog');
    await waitFor("document.querySelector('.breadcrumb').textContent.includes('更新')");
    await screenshot('canvas-project-sidebar');
    await click('summary[aria-label="管理最近项目 画布项目 B · 更新"]');
    await btn('归档','.sidebar .lifecycle-menu[open]');
    await waitFor("!!document.querySelector('.home-content')");
    await btn('已归档','.lifecycle-tabs',true);
    assert(await evaluate("document.querySelector('.home-content').textContent.includes('画布项目 B · 更新')"));
    await click('summary[aria-label="管理项目 画布项目 B · 更新"]');
    await btn('恢复到使用中','.home-content .lifecycle-menu[open]');
    await click('.recent-nav[title="画布项目 B · 更新"]');
    await click('summary[aria-label="管理最近项目 画布项目 B · 更新"]');
    await btn('移到回收站','.sidebar .lifecycle-menu[open]');
    await waitFor("!!document.querySelector('.home-content')");
    await btn('回收站','.lifecycle-tabs',true);
    await click('summary[aria-label="管理项目 画布项目 B · 更新"]');
    await btn('恢复到使用中','.home-content .lifecycle-menu[open]');
    await click('.recent-nav[title="画布项目 A"]');
    await click('button[aria-label="收起项目侧栏"]');await delay(300);
    assert(await evaluate("document.querySelector('.sidebar').getBoundingClientRect().width<90"));
    await click('button[aria-label="展开项目侧栏"]');await delay(300);
    await click('.new-project-button');
    assert(await evaluate("document.querySelector('.new-task-options .selected').textContent.includes('快速出图')"));
    await fill('.new-project-modal input[placeholder="给这次创作起个名字"]','新的画布项目');
    await btn('创建项目','.new-project-modal',true);
    await waitFor("document.querySelector('.breadcrumb').textContent.includes('新的画布项目')");
    let saved=await state();
    assert.equal(saved.projects.find(p=>p.name==='新的画布项目').mode,'canvas');
    assert.equal(saved.projects.find(p=>p.id==='b').nodes[0].id,'b-node');
    assert.equal(saved.projects.find(p=>p.id==='w').name,'工作台专属项目');
    assert.equal(saved.projects.find(p=>p.id==='b').deletedAt,undefined);
    await window.reload();await waitFor("document.querySelector('.sidebar')?.textContent.includes('画布项目 B · 更新')");
    window.setSize(1000,800);await delay(400);
    assert(await evaluate("getComputedStyle(document.querySelector('.sidebar-recent')).display!=='none'"));
    await screenshot('canvas-project-sidebar-narrow');
    checks.push('画布独立项目列表、新建、切换、重命名、归档/删除及恢复、折叠展开、重启保留、窄窗口；原节点与工作台项目保留');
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
