const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "project-routing-smoke");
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
      server: { host: "127.0.0.1", port: 5196, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5196/?qa=routing");
    await waitFor("document.querySelectorAll('button').length>10");
    await evaluate(
      "(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('自动分配项目成员','set');p.id='route';p.mode='workbench';p.autoRunPaused=true;p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.nodes=[];p.edges=[];p.participantModelIds=['text','image'];const b={provider:'模拟接口',protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',status:'unverified',concurrency:1};s.models=[{...b,id:'text',name:'分析师',modelId:'text',category:'reasoning',capabilities:['text','vision']},{...b,id:'image',name:'创作师',modelId:'image',category:'image',capabilities:['image','edit']},{...b,id:'outside',name:'项目外模型',modelId:'other',category:'reasoning',capabilities:['text']}];s.personas=[];s.projects=[p];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id};await saveWorkspace(s)})()",
    );
    await window.reload();
    await waitFor("!!document.querySelector('.wb-send')");
    await evaluate(
      "(()=>{const original=window.fetch.bind(window);window.qaRequests=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return original(url,options);const body=JSON.parse(options.body);window.qaRequests.push(body);if(window.qaHold)await new Promise((resolve,reject)=>{window.qaFinish=resolve;options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true})});const planning=body.messages?.[0]?.content.includes('任务分配器');const c=document.createElement('canvas');c.width=32;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle='#b7d9f0';ctx.fillRect(0,0,32,32);const data=window.qaFail?{ok:false,error:'模拟分析失败'}:planning?{ok:true,text:JSON.stringify(window.qaDecision||{intent:'edit',clarification:''})}:body.action==='image'?{ok:true,images:[c.toDataURL()]}:{ok:true,text:'已分析：保持主体与材质，使用柔和光线。'};return new Response(JSON.stringify({data:{...data,elapsedMs:120,checkedAt:new Date().toISOString()}}),{headers:{'content-type':'application/json'}})}})()",
    );
    assert(
      await evaluate(
        "!document.querySelector('.wb-composer-mode')&&!document.querySelector('.model-quick-picker')",
      ),
    );
    await send("分析产品特点");
    assert.equal(await evaluate("window.qaRequests.length"), 1);
    assert.equal(await evaluate("window.qaRequests[0].config.id"), "text");
    await click(".wb-image-toggle");
    await click('button[aria-label="关闭生成设置"]');
    await send("生成一张产品海报");
    assert.equal(await evaluate("window.qaRequests[1].action"), "image");
    await send("把背景改成蓝色");
    assert.equal(await evaluate("window.qaRequests[2].images.length"), 1);
    let saved = await state();
    assert.equal(saved.projects[0].assets.length, 2);
    assert.equal(
      saved.projects[0].assets[1].parentId,
      saved.projects[0].assets[0].id,
    );
    await click(".wb-image-toggle");
    await send("不要生成图片，只写一段提示词");
    assert.equal(await evaluate("window.qaRequests[3].action"), "chat");
    await send("@项目外模型 分析产品");
    assert.equal(await evaluate("window.qaRequests.length"), 4);
    assert(
      await evaluate(
        "document.querySelector('.wb-chat-messages').textContent.includes('尚未加入')",
      ),
    );
    await evaluate("window.qaHold=true");
    await evaluate(
      "(()=>{const e=document.querySelector('.wb-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'分析产品');e.dispatchEvent(new Event('input',{bubbles:true}))})()",
    );
    await delay(80);
    await click(".wb-send");
    await waitFor("window.qaRequests.length===5");
    await click('button[aria-label="停止请求"]');
    await waitFor("!document.querySelector('button[aria-label=\"停止请求\"]')");
    await screenshot("member-conversation");
    saved = await state();
    assert(saved.projects[0].messages.every((m) => m.delivery !== "pending"));
    checks.push(
      "开关选择对话/生图；按项目成员能力分配；原图保留；项目外成员拦截；停止无遗留任务",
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
