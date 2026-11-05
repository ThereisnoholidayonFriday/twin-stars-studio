const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "project-memory-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let win, server;
const errors = [],
  checks = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = (code) => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 120; i++) {
    if (await evaluate(code)) return;
    await delay(100);
  }
  throw Error("Timed out: " + code);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(120);
}
async function fill(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await delay(100);
}
async function state() {
  await evaluate(
    "new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))",
  );
  return evaluate("import('/src/storage.ts').then(m=>m.loadWorkspace())");
}
async function screenshot(name) {
  win.webContents.invalidate();
  await delay(100);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await win.webContents.capturePage()).toPNG(),
  );
}
const timeout = setTimeout(() => {
  console.error("memory smoke timed out");
  app.exit(1);
}, 90000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5204, strictPort: true },
    });
    await server.listen();
    win = new BrowserWindow({
      width: 1280,
      height: 900,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        offscreen: true,
      },
    });
    win.webContents.on("console-message", (e) => {
      if (e.level === "error" && !e.message.startsWith("ResizeObserver loop"))
        errors.push(e.message);
    });
    await win.loadURL("http://127.0.0.1:5204/?qa=project-memory");
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');
    const s=initialState(),p=makeProject('灯具视觉项目','set'),c=makeProject('独立画布项目','quick');
    p.id='memory';p.mode='workbench';p.autoRunPaused=true;p.participantModelIds=['text'];delete p.skillBinding;
    p.messages=[{id:'source',role:'user',text:'产品灯珠排列不可改变',time:new Date().toISOString()}];
    c.id='canvas-memory';c.mode='canvas';c.autoRunPaused=true;c.participantModelIds=['text'];
    s.projects=[p,c];s.models=[{id:'text',name:'设计助理',provider:'test',protocol:'openai',baseUrl:'https://example.invalid/v1',modelId:'text',category:'reasoning',capabilities:['text'],status:'unverified',concurrency:1}];s.personas=[];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;
    await saveWorkspace(s);
  })()`);
    await win.loadURL("http://127.0.0.1:5204/?qa=project-memory");
    await waitFor("!!document.querySelector('.project-memory-button')");
    await evaluate(
      `window.__requests=[];const original=window.fetch.bind(window);window.fetch=async(...args)=>{if(String(args[0]).includes('/api/studio/model')){window.__requests.push(JSON.parse(args[1].body));return new Response(JSON.stringify({data:{ok:true,text:'已按项目记忆继续。',elapsedMs:1,checkedAt:new Date().toISOString()}}),{status:200,headers:{'Content-Type':'application/json'}})}return original(...args)};true`,
    );
    await click('button[aria-label="记住这条"]');
    await click(".project-memory-button");
    assert.equal(
      await evaluate(
        "document.querySelector('.project-memory-entry textarea').value",
      ),
      "产品灯珠排列不可改变",
    );
    await fill(
      ".project-memory-entry textarea",
      "产品灯珠排列不可改变；不添加文字或水印",
    );
    await screenshot("memory-desktop");
    await click(".project-memory-dialog button[type=submit]");
    assert.equal(
      (await state()).projects[0].memory.entries[0].text,
      "产品灯珠排列不可改变；不添加文字或水印",
    );
    await fill(".wb-composer textarea", "继续之前的方案");
    await click(".wb-send");
    await waitFor(
      "window.__requests.length>0 && !document.querySelector('button[aria-label=\"停止请求\"]')",
    );
    const requests = await evaluate("window.__requests");
    assert(
      JSON.stringify(requests).includes(
        "产品灯珠排列不可改变；不添加文字或水印",
      ),
    );
    assert.equal(requests.length, 1);
    checks.push("记住消息、编辑记忆、实际请求携带共享要求，无额外摘要请求");
    await state();
    await win.loadURL("http://127.0.0.1:5204/?qa=project-memory");
    await waitFor("!!document.querySelector('.project-memory-button')");
    await click(".project-memory-button");
    assert(
      (
        await evaluate(
          "document.querySelector('.project-memory-entry textarea').value",
        )
      ).includes("水印"),
    );
    win.setSize(760, 740);
    await delay(250);
    await screenshot("memory-narrow");
    assert(
      await evaluate(
        "(()=>{const r=document.querySelector('.project-memory-dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.height<=innerHeight})()",
      ),
    );
    await evaluate(
      "document.querySelector('.project-memory-dialog').dispatchEvent(new Event('cancel',{cancelable:true}))",
    );
    await waitFor("!document.querySelector('.project-memory-dialog')");
    checks.push("本地持久化恢复、窄窗口完整显示、取消关闭");
    await evaluate(
      `(async()=>{const {loadWorkspace,saveWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace();s.view='canvas';s.activeMode='canvas';s.activeProjectId='canvas-memory';s.lastProjectByMode={workbench:'memory',canvas:'canvas-memory'};await saveWorkspace(s)})()`,
    );
    await win.loadURL("http://127.0.0.1:5204/?qa=project-memory");
    await waitFor("!!document.querySelector('.project-memory-button')");
    await click(".project-memory-button");
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.project-memory-entry').length",
      ),
      0,
    );
    await screenshot("canvas-memory");
    checks.push("画布使用同一记忆入口，独立项目不继承其他项目记忆");
    assert.deepEqual(errors, []);
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify({ ok: true, checks, errors }, null, 2),
    );
    console.log(JSON.stringify({ ok: true, checks, errors }));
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
    if (win) await screenshot("failure").catch(() => {});
    clearTimeout(timeout);
    await server?.close();
    app.exit(1);
  });
