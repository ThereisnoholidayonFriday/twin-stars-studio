// Run with: node node_modules/electron/cli.js scripts/canvas-session-smoke.cjs
// Uses synthetic data and port 5243; run these canvas audit scripts sequentially.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache/canvas-session-audit");
app.setPath("userData", path.join(output, "session-profile-" + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const errors = [],
  checks = [],
  findings = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms)),
  run = (code) => win.webContents.executeJavaScript(code);
async function wait(code) {
  for (let i = 0; i < 200; i++) {
    if (await run(code)) return;
    await delay(75);
  }
  throw new Error("Timeout: " + code);
}
async function click(selector) {
  await wait(`!!document.querySelector(${JSON.stringify(selector)})`);
  await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(100);
}
async function state() {
  await run(
    `new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`,
  );
  return run(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function choose(id) {
  await run(
    `(()=>{const e=document.querySelector('select[aria-label="切换画布"]');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  );
  await delay(200);
}
async function openCanvas(name) {
  await run(
    `Array.from(document.querySelectorAll('.project-tree-entry')).find(e=>e.title===${JSON.stringify(name)}).click()`,
  );
  await delay(250);
}
const timer = setTimeout(() => {
  console.error("session audit timeout");
  app.exit(1);
}, 150000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      cacheDir: path.join(output, "vite-session-cache"),
      server: {
        host: "127.0.0.1",
        port: 5243,
        strictPort: true,
        hmr: false,
        watch: null,
      },
    });
    await server.listen();
    win = new BrowserWindow({
      width: 1580,
      height: 1000,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: true,
        backgroundThrottling: false,
      },
    });
    win.webContents.on("console-message", (e) => {
      if (e.level === "error" && !/WebSocket|ResizeObserver/.test(e.message))
        errors.push(e.message);
    });
    await win.loadURL("http://127.0.0.1:5243/?qa=canvas-session-full-audit");
    await wait(`!!document.querySelector('.studio-shell')`);
    await run(
      `(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts'),{normalizeProject,addCanvas,patchCanvas}=await import('/src/projectCanvases.ts');const s=initialState();const make=(id,name)=>{let p=makeProject(name,'fine');p.id=id;p.tasks=[];p.messages=[];p.assets=[];p.documents=[];p.nodes=[];p.edges=[];p.autoRunPaused=true;p.participantModelIds=['qa-image'];p.viewport={x:30,y:60,zoom:.7};return normalizeProject(p)};let p=make('session-p','会话主项目'),other=make('other-p','独立项目');const gen=(id)=>({id,type:'studio',position:{x:120,y:20},data:{kind:'generate',label:id,operation:'generate',modelId:'qa-image',prompt:'合成测试图片',count:1,outputSizeMode:'custom',width:512,height:512}});p=patchCanvas(p,p.canvases[0].id,{nodes:[gen('root-gen')]});p=addCanvas(p,'child-a','子画布 A');p=patchCanvas(p,'child-a',{nodes:[gen('child-gen')],viewport:{x:30,y:60,zoom:.7},canvasChat:[{id:'h',role:'user',content:'子画布历史正文',time:'now'}]});p.activeCanvasId=p.canvases[0].id;other.canvases[0].name='独立画布';s.projects=[p,other];s.models=[{id:'qa-image',name:'验收图像模型',provider:'custom',protocol:'openai',category:'image',baseUrl:'http://127.0.0.1:9/v1',modelId:'qa-only',status:'unverified',capabilities:['image','edit'],concurrency:2}];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=false;await saveWorkspace(s)})()`,
    );
    await win.reload();
    await wait(`!!document.querySelector('.canvas-run-workflow')`);
    await run(
      `(()=>{const fetcher=window.fetch.bind(window);window.qaRequests=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return fetcher(url,options);const task={body:JSON.parse(options.body),aborted:false};window.qaRequests.push(task);await new Promise((resolve,reject)=>{task.finish=resolve;options.signal?.addEventListener('abort',()=>{task.aborted=true;reject(new DOMException('Stopped','AbortError'))},{once:true})});const c=document.createElement('canvas');c.width=512;c.height=512;c.getContext('2d').fillRect(0,0,512,512);return new Response(JSON.stringify({data:{ok:true,images:[c.toDataURL()],elapsedMs:15}}),{headers:{'content-type':'application/json'}})}})()`,
    );
    console.log("session fixture ready");
    await click(".canvas-run-workflow");
    await wait(`window.qaRequests.length===1`);
    await choose("child-a");
    await wait(
      `!!document.querySelector('[data-project-session="canvas:session-p:child-a"] .canvas-run-workflow')`,
    );
    assert(
      await run(
        `document.querySelector('[data-project-session="canvas:session-p:session-p-canvas"]').hidden`,
      ),
    );
    await click(
      '[data-project-session="canvas:session-p:child-a"] .canvas-run-workflow',
    );
    await wait(`window.qaRequests.length===2`);
    await run(
      `Array.from(document.querySelectorAll('.project-tree-title')).find(e=>e.textContent.includes('独立项目')).click()`,
    );
    await openCanvas("独立画布");
    assert(await run(`window.qaRequests.every(r=>!r.aborted)`));
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Delete" });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Delete" });
    await delay(60);
    let saved = await state();
    assert.equal(saved.projects[0].nodes.length, 1);
    assert.equal(saved.projects[0].canvases[1].nodes.length, 1);
    await run(`window.qaRequests[0].finish()`);
    await wait(
      `!document.querySelector('[data-project-session="canvas:session-p:session-p-canvas"]')`,
    );
    await run(`window.qaRequests[1].finish()`);
    await wait(
      `!document.querySelector('[data-project-session="canvas:session-p:child-a"]')`,
    );
    saved = await state();
    let p = saved.projects.find((p) => p.id === "session-p");
    assert.equal(p.assets.length, 2);
    assert.equal(p.nodes.filter((n) => n.data.kind === "result").length, 1);
    assert.equal(
      p.canvases[1].nodes.filter((n) => n.data.kind === "result").length,
      1,
    );
    assert.equal(
      saved.projects.find((p) => p.id === "other-p").assets.length,
      0,
    );
    checks.push(
      "根画布与子画布并发生成，跨项目导航不取消；隐藏画布不响应Delete；后台结果分别回原画布，共享素材保留且不污染其他项目",
    );
    console.log("background isolation passed");
    await openCanvas("子画布 A");
    await wait(
      `!!document.querySelector('[data-project-session="canvas:session-p:child-a"] [data-id="child-gen"]')`,
    );
    const selector =
      '[data-project-session="canvas:session-p:child-a"] [data-id="child-gen"] .sn-heading';
    const pos = await run(
      `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
    );
    const before = (await state()).projects
      .find((p) => p.id === "session-p")
      .canvases[1].nodes.find((n) => n.id === "child-gen").position;
    win.webContents.sendInputEvent({ type: "mouseMove", ...pos });
    win.webContents.sendInputEvent({
      type: "mouseDown",
      ...pos,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= 15; i++) {
      win.webContents.sendInputEvent({
        type: "mouseMove",
        x: pos.x + 8 * i,
        y: pos.y + 4 * i,
        button: "left",
        buttons: 1,
      });
      await delay(16);
    }
    const mid = (await state()).projects
      .find((p) => p.id === "session-p")
      .canvases[1].nodes.find((n) => n.id === "child-gen").position;
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: pos.x + 120,
      y: pos.y + 60,
      button: "left",
      clickCount: 1,
    });
    await delay(120);
    const after = (await state()).projects
      .find((p) => p.id === "session-p")
      .canvases[1].nodes.find((n) => n.id === "child-gen").position;
    assert(after.x > before.x + 50);
    assert.deepEqual(mid, after, "显式 flush 必须保存仍在拖动中的最新坐标");
    await choose("session-p-canvas");
    await choose("child-a");
    assert.equal(
      (await state()).projects
        .find((p) => p.id === "session-p")
        .canvases[1].nodes.find((n) => n.id === "child-gen").position.x,
      after.x,
    );
    await win.reload();
    await wait(`!!document.querySelector('[data-id="child-gen"]')`);
    saved = await state();
    p = saved.projects.find((p) => p.id === "session-p");
    assert.equal(
      p.canvases[1].nodes.find((n) => n.id === "child-gen").position.x,
      after.x,
    );
    assert.equal(p.assets.length, 2);
    checks.push(
      "拖动完成保存、子画布来回切换、刷新恢复保留位置及结果，不携带其他画布临时节点",
    );
    await click('[aria-label="抓手工具"]');
    const pane = await run(
      `(()=>{const r=document.querySelector('[data-project-session="canvas:session-p:child-a"] .react-flow').getBoundingClientRect();return{x:Math.round(r.right-120),y:Math.round(r.y+r.height/2)}})()`,
    );
    const panBefore = (await state()).projects.find((p) => p.id === "session-p")
      .canvases[1].viewport;
    win.webContents.sendInputEvent({ type: "mouseMove", ...pane });
    win.webContents.sendInputEvent({
      type: "mouseDown",
      ...pane,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= 10; i++) {
      win.webContents.sendInputEvent({
        type: "mouseMove",
        x: pane.x - 8 * i,
        y: pane.y + 4 * i,
        button: "left",
        buttons: 1,
      });
      await delay(16);
    }
    const panMid = (await state()).projects.find((p) => p.id === "session-p")
      .canvases[1].viewport;
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: pane.x - 80,
      y: pane.y + 40,
      button: "left",
      clickCount: 1,
    });
    await delay(100);
    const panAfter = (await state()).projects.find((p) => p.id === "session-p")
      .canvases[1].viewport;
    assert(panMid.x < panBefore.x - 50, "抓手必须真正平移画布");
    assert.deepEqual(panMid, panAfter, "平移中 flush 必须保存最新视口");
    checks.push("鼠标仍按住的节点拖动和抓手平移，显式flush均保存最新坐标/视口");
    await fs.writeFile(
      path.join(output, "session-report.json"),
      JSON.stringify(
        {
          ok: true,
          mockedImageCalls: 2,
          paidCalls: 0,
          checks,
          findings,
          errors,
        },
        null,
        2,
      ),
    );
    console.log(JSON.stringify({ ok: true, checks, findings, errors }));
    clearTimeout(timer);
    win.destroy();
    app.exit(errors.length ? 1 : 0);
  })
  .catch(async (error) => {
    console.error(error);
    await fs.writeFile(
      path.join(output, "session-report.json"),
      JSON.stringify(
        { ok: false, error: String(error), checks, findings, errors },
        null,
        2,
      ),
    );
    if (win)
      await fs.writeFile(
        path.join(output, "session-failure.png"),
        (await win.webContents.capturePage()).toPNG(),
      );
    clearTimeout(timer);
    win?.destroy();
    app.exit(1);
  });
