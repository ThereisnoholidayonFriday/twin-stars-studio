const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "release-content-smoke");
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

const timeout = setTimeout(() => {
  console.error("release smoke timeout");
  app.exit(1);
}, 90000);
const clickText = async (selector, text) => {
  await waitFor(
    "Array.from(document.querySelectorAll(" +
      JSON.stringify(selector) +
      ")).some(e=>e.textContent.includes(" +
      JSON.stringify(text) +
      "))",
  );
  await evaluate(
    "Array.from(document.querySelectorAll(" +
      JSON.stringify(selector) +
      ")).find(e=>e.textContent.includes(" +
      JSON.stringify(text) +
      ")).click()",
  );
  await delay(150);
};
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5197, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5197/?qa=release-content");
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate(
      "(async()=>{const {initialState}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');await saveWorkspace(initialState())})()",
    );
    await window.reload();
    await waitFor("!!document.querySelector('button[title=\"API 设置\"]')");
    let saved = await state();
    assert.equal(saved.projects.length, 0);
    assert.equal(saved.models.length, 0);
    assert.equal(saved.personas.length, 0);
    assert.equal(saved.connectors.length, 0);
    assert(
      await evaluate(
        "!document.body.innerText.includes('UI 原型')&&!document.body.innerText.includes('LOOM')",
      ),
    );
    await click('button[title="API 设置"]');
    await clickText(".settings-nav-item", "工作空间");
    assert(
      await evaluate(
        "!document.querySelector('.settings-member-list')&&!document.querySelector('.settings-invite-form')&&!document.querySelector('.settings-permission-table')",
      ),
    );
    assert(
      await evaluate(
        "!document.querySelector('.settings-nav').textContent.includes('工具与连接器')",
      ),
    );
    await fill('input[aria-label="工作空间名称"]', "正式创作工作室");
    await click('.settings-team-name button[type="submit"]');
    saved = await state();
    assert.equal(saved.teamName, "正式创作工作室");
    await screenshot("workspace-settings");
    await window.reload();
    await waitFor("!!document.querySelector('.settings-nav')");
    await clickText(".settings-nav-item", "工作空间");
    assert.equal(
      await evaluate(
        "document.querySelector('input[aria-label=\"工作空间名称\"]').value",
      ),
      "正式创作工作室",
    );
    await clickText("button", "新建项目");
    await waitFor("!!document.querySelector('.new-project-modal')");
    assert(
      await evaluate(
        "!document.querySelector('.new-project-modal input[type=checkbox]')&&!document.querySelector('.new-project-modal').textContent.includes('示例')",
      ),
    );
    await screenshot("new-project");
    await clickText(".new-project-modal button", "取消");
    checks.push(
      "空白工作空间无默认项目/素材/模型/身份；移除原型标识、演示团队和未接入连接器；工作空间名称重启后保留；新建项目不提供样例",
    );
    await evaluate(
      "(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('正式详情策划','quick');p.id='release-detail';p.mode='canvas';p.autoRunPaused=true;p.messages=[];p.assets=[{id:'source',name:'用户原图',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=',width:1,height:1,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()}];p.requirements=[{id:'r1',title:'产品主图',copy:'',description:'保留产品结构，浅色背景',size:'1024 × 1024',confirmed:true},{id:'r2',title:'材质细节',copy:'',description:'放大真实纹理',size:'1024 × 1024',confirmed:true}];p.nodes=[{id:'detail',type:'studio',position:{x:0,y:0},selected:true,data:{kind:'detail',operation:'detail',label:'详情页'}}];p.edges=[];p.viewport={x:100,y:100,zoom:1};const old=makeProject('LOOM · 春日的松弛感','set',true);s.projects=[p,old];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.lastProjectByMode={canvas:p.id};await saveWorkspace(s)})()",
    );
    await window.reload();
    await waitFor("!!document.querySelector('.canvas-workspace')");
    saved = await state();
    assert.equal(saved.projects.length, 1);
    assert.equal(saved.projects[0].assets.length, 1);
    await clickText("button", "图需策划");
    await waitFor("!!document.querySelector('[aria-label=\"一键详情\"]')");
    assert(
      await evaluate(
        "!document.querySelector('[aria-label=\"一键详情\"]').textContent.match(/示例|演示|原型/)",
      ),
    );
    await clickText(
      '.quick-detail-modal button,.detail-modal button, [aria-label="一键详情"] button',
      "保留策划并继续",
    );
    await clickText('[aria-label="一键详情"] button', "创建生图节点");
    await waitFor("!document.querySelector('[aria-label=\"一键详情\"]')");
    saved = await state();
    const p = saved.projects[0];
    assert.equal(p.assets.length, 1);
    assert.equal(p.tasks.length, 0);
    const created = p.nodes.filter((n) => n.data.kind === "generate");
    assert.equal(created.length, 2);
    assert(
      created.every(
        (n) => !n.data.url && !n.data.demo && n.data.status === "待执行",
      ),
    );
    assert.equal(
      p.edges.filter((e) => created.some((n) => n.id === e.target)).length,
      2,
    );
    await screenshot("detail-generation-nodes");
    checks.push(
      "旧版未修改内置样例退出工作空间；真实项目原图保留；详情策划创建真实生图节点和参考连线，不伪造结果或完成任务",
    );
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
