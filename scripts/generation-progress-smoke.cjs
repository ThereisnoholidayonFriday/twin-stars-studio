const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "generation-progress-smoke");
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
async function fixtures() {
  await evaluate(
    String.raw`(()=>{const original=window.fetch.bind(window),encoder=new TextEncoder();window.qaRequests=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return original(url,options);const body=JSON.parse(options.body);const task={body};window.qaRequests.push(task);return new Response(new ReadableStream({start(controller){task.emit=p=>controller.enqueue(encoder.encode(JSON.stringify({type:'progress',progress:p})+'\n'));task.finish=(fail=false)=>{const c=document.createElement('canvas'),size=(body.size||'1024x1024').split('x').map(Number);c.width=size[0];c.height=size[1];const ctx=c.getContext('2d');ctx.fillStyle=window.qaRequests.length%2?'#d1e6df':'#e2ddf2';ctx.fillRect(0,0,c.width,c.height);controller.enqueue(encoder.encode(JSON.stringify({type:'result',data:fail?{ok:false,error:'测试失败',elapsedMs:150}:{ok:true,images:[c.toDataURL()],elapsedMs:150}})+'\n'));controller.close()};options.signal.addEventListener('abort',()=>{task.aborted=true;controller.error(new DOMException('Stopped','AbortError'))},{once:true})}}),{headers:{'content-type':'application/x-ndjson'}})}})()`,
  );
}
const timeout = setTimeout(() => {
  console.error("progress smoke timeout");
  app.exit(1);
}, 120000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5192, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5192/?qa=generation-progress-smoke");
    await waitFor(`document.querySelectorAll('button').length>10`);
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('图片生成进度','quick'),w=makeProject('工作台进度','set');p.id='progress';p.mode='canvas';p.autoRunPaused=true;p.tasks=[];p.messages=[];p.assets=[];p.viewport={x:50,y:100,zoom:.85};p.nodes=[{id:'gen',type:'studio',position:{x:0,y:0},data:{kind:'generate',label:'图片生成',operation:'generate',modelId:'qa-image',prompt:'浅色场景',count:2,outputSizeMode:'custom',width:512,height:512}}];p.edges=[];w.id='workbench';w.mode='workbench';w.autoRunPaused=true;w.tasks=[];w.messages=[];w.assets=[];w.participantModelIds=['qa-image'];w.activeChatModelId='qa-image';w.workbenchImageSettings={enabled:true,ratio:'1:1',resolution:'2K',count:1};s.projects=[p,w];s.models=[{id:'qa-image',name:'图像模型',provider:'custom',protocol:'openai',category:'image',baseUrl:'http://127.0.0.1:9/v1',modelId:'qa-only',status:'unverified',capabilities:['image','edit'],concurrency:1}];s.view='canvas';s.activeMode='canvas';s.activeProjectId=p.id;s.lastProjectByMode={canvas:p.id,workbench:w.id};await saveWorkspace(s)})()`,
    );
    await window.reload();
    await waitFor(`!!document.querySelector('[data-id="gen"] .sn-run')`);
    await fixtures();
    await click('[data-id="gen"] .sn-run');
    await waitFor(
      `window.qaRequests.length===1&&document.querySelectorAll('.canvas-generation-placeholder').length===2`,
    );
    assert.equal((await state()).projects[0].nodes.length, 1);
    assert(await evaluate(`window.qaRequests[0].body.streamProgress===true`));
    await evaluate(
      `window.qaRequests[0].emit({stage:'generating',percent:42})`,
    );
    await waitFor(
      `document.querySelector('.igp-percent')?.textContent==='42%'`,
    );
    assert.equal(
      await evaluate(
        `document.querySelectorAll('.igp-percent')[1].textContent`,
      ),
      "0%",
    );
    const dotBefore = await evaluate(
      `JSON.stringify(Array.from(document.querySelectorAll('.igp-dots i')).map(e=>getComputedStyle(e).transform))`,
    );
    await delay(400);
    const dotAfter = await evaluate(
      `JSON.stringify(Array.from(document.querySelectorAll('.igp-dots i')).map(e=>getComputedStyle(e).transform))`,
    );
    assert.notEqual(dotBefore, dotAfter);
    await screenshot("canvas-generating");
    await evaluate(`window.qaRequests[0].emit({stage:'generating'})`);
    await waitFor(
      `document.querySelector('.igp-percent')?.textContent==='···'`,
    );
    await delay(500);
    assert.equal(
      await evaluate(
        `document.querySelector('.igp-percent').hasAttribute('aria-valuenow')`,
      ),
      false,
    );
    await evaluate(`window.qaRequests[0].finish()`);
    await waitFor(`window.qaRequests.length===2`);
    await evaluate(
      `window.qaRequests[1].emit({stage:'generating',percent:78})`,
    );
    await waitFor(
      `document.querySelectorAll('.igp-percent')[1]?.textContent==='78%'`,
    );
    await evaluate(`window.qaRequests[1].finish()`);
    await waitFor(
      `document.querySelectorAll('.canvas-generation-placeholder').length===0&&document.querySelectorAll('.studio-picture').length===2`,
    );
    let saved = await state();
    assert.equal(saved.projects[0].assets.length, 2);
    assert(
      !saved.projects[0].nodes.some((n) => n.type === "generationProgress"),
    );
    checks.push(
      "双图独立进度、真实百分比、缺少进度不伪造、动效、完成替换、占位不保存",
    );
    await click('[data-id="gen"] .sn-run');
    await waitFor(`window.qaRequests.length===3`);
    await evaluate(
      `document.querySelector('.canvas-execution-controls button svg.lucide-square').closest('button').click()`,
    );
    await waitFor(
      `document.querySelectorAll('.canvas-generation-placeholder').length===0`,
    );
    assert(await evaluate(`window.qaRequests[2].aborted`));
    assert.equal(await evaluate(`window.qaRequests.length`), 3);
    await click('[data-id="gen"] .sn-run');
    await waitFor(`window.qaRequests.length===4`);
    await evaluate(`window.qaRequests[3].finish(true)`);
    await waitFor(
      `document.querySelectorAll('.canvas-generation-placeholder').length===0`,
    );
    assert.equal(await evaluate(`window.qaRequests.length`), 4);
    checks.push("取消与失败清除占位、不自动重提请求");
    await evaluate(
      `Array.from(document.querySelectorAll('.mode-switch button')).find(b=>b.textContent.includes('设计工作台')).click()`,
    );
    await waitFor(`!!document.querySelector('.wb-composer textarea')`);
    await evaluate(
      `(()=>{const e=document.querySelector('.wb-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'生成一张柔和光线产品图');e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
    );
    await delay(100);
    await click(".wb-send");
    await waitFor(
      `window.qaRequests.length===5&&!!document.querySelector('.wb-generation-placeholder')`,
    );
    await evaluate(
      `window.qaRequests[4].emit({stage:'generating',percent:36})`,
    );
    await waitFor(
      `document.querySelector('.wb-generation-placeholder .igp-percent')?.textContent==='36%'`,
    );
    await screenshot("workbench-generating");
    window.webContents.debugger.attach("1.3");
    await window.webContents.debugger.sendCommand(
      "Emulation.setEmulatedMedia",
      { features: [{ name: "prefers-reduced-motion", value: "reduce" }] },
    );
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector('.igp-dots i')).animationName`,
      ),
      "none",
    );
    window.webContents.debugger.detach();
    await evaluate(`window.qaRequests[4].finish()`);
    await waitFor(
      `!document.querySelector('.wb-generation-placeholder')&&!!document.querySelector('.wb-chat-gallery img')`,
    );
    checks.push("工作台实时进度与结果替换、减少动态效果偏好");
    saved = await state();
    assert(!JSON.stringify(saved).includes("generationProgress"));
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

