const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "composer-expansion-smoke");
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
      server: { host: "127.0.0.1", port: 5199, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5199/?qa=composer-expansion");
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate(
      "(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('自动分配项目成员','set');p.id='route';p.mode='workbench';p.autoRunPaused=true;p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.nodes=[];p.edges=[];p.participantModelIds=['text','image'];const b={provider:'模拟接口',protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',status:'unverified',concurrency:1};s.models=[{...b,id:'text',name:'分析师',modelId:'text',category:'reasoning',capabilities:['text','vision']},{...b,id:'image',name:'创作师',modelId:'image',category:'image',capabilities:['image','edit']},{...b,id:'outside',name:'项目外模型',modelId:'other',category:'reasoning',capabilities:['text']}];s.personas=[];s.projects=[p];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id};await saveWorkspace(s)})()",
    );
    await window.reload();
    await waitFor("!!document.querySelector('.wb-send')");
    await evaluate(
      "(()=>{const original=window.fetch.bind(window);window.qaRequests=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return original(url,options);const body=JSON.parse(options.body);window.qaRequests.push(body);if(window.qaHold)await new Promise((resolve,reject)=>{window.qaFinish=resolve;options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true})});const planning=body.messages?.[0]?.content.includes('任务分配器');const c=document.createElement('canvas');c.width=32;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle='hsl('+(window.qaRequests.length*53)+',55%,65%)';ctx.fillRect(0,0,32,32);const data=window.qaFail?{ok:false,error:'模拟分析失败'}:planning?{ok:true,text:JSON.stringify(window.qaDecision||{intent:'edit',clarification:''})}:body.action==='image'?{ok:true,images:[c.toDataURL()]}:{ok:true,text:'已分析：保持主体与材质，使用柔和光线。'};return new Response(JSON.stringify({data:{...data,elapsedMs:120,checkedAt:new Date().toISOString()}}),{headers:{'content-type':'application/json'}})}})()",
    );
    const longText = "这是用于长提示词编辑的内容，保留主体与细节。".repeat(100);
    async function text(selector, value) {
      await evaluate(
        "(()=>{const e=document.querySelector(" +
          JSON.stringify(selector) +
          ');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,' +
          JSON.stringify(value) +
          ');e.dispatchEvent(new Event("input",{bubbles:true}))})()',
      );
      await delay(150);
    }
    const bounds = (selector) =>
      evaluate(
        "(()=>{const r=document.querySelector(" +
          JSON.stringify(selector) +
          ").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right}})()",
      );
    assert((await bounds(".wb-composer textarea")).height >= 150);
    await text(".wb-composer textarea", longText);
    assert((await bounds(".wb-composer textarea")).height >= 250);
    await evaluate(
      "document.querySelector('.wb-composer textarea').setSelectionRange(10,18)",
    );
    await click('button[aria-label="展开输入区域"]');
    assert((await bounds(".wb-composer textarea")).height > 400);
    assert.equal(
      await evaluate("document.querySelector('.wb-composer textarea').value"),
      longText,
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.wb-composer textarea').selectionStart",
      ),
      10,
    );
    await screenshot("workbench-expanded");
    await evaluate(
      "document.querySelector('.wb-composer textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
    );
    assert.equal(
      await evaluate("!!document.querySelector('.wb-composer-expanded')"),
      false,
    );
    assert.equal(
      await evaluate("document.querySelector('.wb-composer textarea').value"),
      longText,
    );
    await screenshot("workbench-normal");
    checks.push("工作台输入自动增高；展开大编辑器；Esc 收起；长文本及光标保留");
    await evaluate(
      "(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('跟随节点创作','quick');p.id='follow';p.mode='canvas';p.autoRunPaused=true;p.tasks=[];p.assets=[];p.documents=[];p.messages=[];p.nodes=[{id:'a',type:'studio',selected:true,position:{x:500,y:30},data:{kind:'generate',operation:'generate',label:'图片节点 1',prompt:'柔和光线'}},{id:'b',type:'studio',position:{x:1000,y:30},data:{kind:'generate',operation:'generate',label:'图片节点 2',prompt:'第二张图片'}}];p.edges=[];p.viewport={x:0,y:20,zoom:.7};s.projects=[p];s.view='canvas';s.activeMode='canvas';s.activeProjectId=p.id;s.lastProjectByMode={canvas:p.id};await saveWorkspace(s)})()",
    );
    await window.reload();
    await waitFor(
      "document.querySelector('.cc-composer')?.getAttribute('data-anchor-id')==='a'",
    );
    await delay(600);
    const before = await bounds(".cc-composer");
    const nodeBefore = await bounds(".react-flow__node[data-id=a]");
    assert(Math.abs(before.y - nodeBefore.bottom - 14) < 3);
    await screenshot("canvas-follow");
    // Real pointer drag exercises the live React Flow position subscription.
    const nx = Math.round(nodeBefore.x + 60),
      ny = Math.round(nodeBefore.y + 18);
    window.webContents.sendInputEvent({ type: "mouseMove", x: nx, y: ny });
    window.webContents.sendInputEvent({
      type: "mouseDown",
      x: nx,
      y: ny,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= 10; i++) {
      window.webContents.sendInputEvent({
        type: "mouseMove",
        x: nx + i * 8,
        y: ny + i * 5,
        button: "left",
      });
      await delay(20);
    }
    window.webContents.sendInputEvent({
      type: "mouseUp",
      x: nx + 80,
      y: ny + 50,
      button: "left",
      clickCount: 1,
    });
    await delay(300);
    const after = await bounds(".cc-composer"),
      nodeAfter = await bounds(".react-flow__node[data-id=a]");
    assert(nodeAfter.x > nodeBefore.x + 50);
    assert(Math.abs(after.y - nodeAfter.bottom - 14) < 3);
    assert.equal(after.width, before.width);
    await evaluate(
      "Array.from(document.querySelectorAll('.canvas-bottom-bar button')).find(b=>b.textContent.trim()==='+').click()",
    );
    await delay(500);
    const zoomed = await bounds(".cc-composer");
    assert.equal(zoomed.width, before.width);
    assert(
      (await bounds(".react-flow__node[data-id=a]")).width > nodeAfter.width,
    );
    const pane = await bounds(".canvas-flow-wrap");
    const px = Math.round(pane.right - 50),
      py = Math.round(pane.bottom - 60);
    window.webContents.sendInputEvent({ type: "mouseMove", x: px, y: py });
    window.webContents.sendInputEvent({
      type: "mouseDown",
      x: px,
      y: py,
      button: "middle",
      clickCount: 1,
    });
    for (let i = 1; i <= 8; i++) {
      window.webContents.sendInputEvent({
        type: "mouseMove",
        x: px - i * 6,
        y: py - i * 4,
        button: "middle",
      });
      await delay(20);
    }
    window.webContents.sendInputEvent({
      type: "mouseUp",
      x: px - 48,
      y: py - 32,
      button: "middle",
      clickCount: 1,
    });
    await delay(200);
    assert.equal((await bounds(".cc-composer")).width, before.width);
    checks.push("缩放和平移画布时创作框保持可读尺寸");
    await text(".cc-prompt", longText);
    await click('button[aria-label="展开大编辑器"]');
    assert((await bounds(".cc-prompt")).height > 350);
    assert.equal(
      await evaluate("document.querySelector('.cc-prompt').value"),
      longText,
    );
    await screenshot("canvas-expanded");
    await click('button[aria-label="收起大编辑器"]');
    assert.equal(
      await evaluate("document.querySelector('.cc-prompt').value"),
      longText,
    );
    await click(".react-flow__node[data-id=b]");
    await waitFor(
      "document.querySelector('.cc-composer').getAttribute('data-anchor-id')==='b'",
    );
    assert.equal(
      await evaluate("document.querySelector('.cc-prompt').value"),
      "第二张图片",
    );
    await click(".react-flow__pane");
    await waitFor("document.querySelector('.cc-composer').hidden");
    await click(".react-flow__node[data-id=a]");
    await waitFor("!document.querySelector('.cc-composer').hidden");
    assert.equal(
      await evaluate("document.querySelector('.cc-prompt').value"),
      longText,
    );
    window.setSize(900, 760);
    await delay(500);
    const narrow = await bounds(".cc-composer"),
      stage = await bounds(".canvas-flow-wrap");
    assert(
      narrow.x >= stage.x &&
        narrow.right <= stage.right + 1 &&
        narrow.y >= stage.y &&
        narrow.bottom <= stage.bottom + 1,
    );
    await click('button[aria-label="展开大编辑器"]');
    await screenshot("canvas-expanded-narrow");
    const expanded = await bounds(".cc-composer");
    assert(expanded.bottom <= stage.bottom + 1);
    checks.push(
      "创作框跟随节点拖动，保持尺寸；切换节点同步内容；空白收起；展开不丢失提示词；窄窗口避让",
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
