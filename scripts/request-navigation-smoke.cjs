const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "request-navigation-smoke");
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
  console.error("navigation smoke timeout");
  app.exit(1);
}, 180000);
const mode = async (label) => {
  await evaluate(
    `Array.from(document.querySelectorAll('.mode-switch button')).find(b=>b.textContent.includes(${JSON.stringify(label)})).click()`,
  );
  await delay(250);
};
const nav = async (label) => {
  await evaluate(
    `Array.from(document.querySelectorAll('.nav-item')).find(b=>b.title===${JSON.stringify(label)}).click()`,
  );
  await delay(250);
};
const open = async (name) => click(`.recent-nav[title="${name}"]`);
const send = async () => {
  await evaluate(
    `(()=>{const e=document.querySelector('[data-project-session="workbench:workbench"] .wb-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'生成一张等待较长时间的测试图片');e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
  await delay(100);
  await click('[data-project-session="workbench:workbench"] .wb-send');
};
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5193, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5193/?qa=request-navigation");
    await waitFor(`document.querySelectorAll('button').length>10`);
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('后台画布','quick'),w=makeProject('后台对话','set'),other=makeProject('另一个项目','set');p.id='progress';p.mode='canvas';w.id='workbench';w.mode='workbench';other.id='other';other.mode='workbench';for(const v of [p,w,other]){v.autoRunPaused=true;v.tasks=[];v.messages=[];v.assets=[];v.documents=[];v.nodes=[];v.edges=[];v.viewport={x:50,y:100,zoom:.85}}p.nodes=[{id:'gen',type:'studio',position:{x:0,y:0},selected:true,data:{kind:'generate',label:'图片生成',operation:'generate',modelId:'qa-image',prompt:'浅色场景',count:1,outputSizeMode:'custom',width:512,height:512}}];w.participantModelIds=['qa-image'];w.activeChatModelId='qa-image';w.workbenchImageSettings={enabled:true,ratio:'1:1',resolution:'2K',count:1};s.projects=[p,w,other];s.models=[{id:'qa-image',name:'图像模型',provider:'custom',protocol:'openai',category:'image',baseUrl:'http://127.0.0.1:9/v1',modelId:'qa-only',timeoutSeconds:60,status:'unverified',capabilities:['image','edit'],concurrency:2}];s.personas=[];s.view='canvas';s.activeMode='canvas';s.activeProjectId=p.id;s.lastProjectByMode={canvas:p.id,workbench:w.id};await saveWorkspace(s)})()`,
    );
    await window.reload();
    await waitFor(`!!document.querySelector('[data-id="gen"] .sn-run')`);
    await fixtures();
    await click('[data-id="gen"] .sn-run');
    await waitFor("window.qaRequests.length===1");
    await mode("设计工作台");
    await waitFor(`!!document.querySelector('.wb-composer textarea')`);
    assert(
      await evaluate(
        `document.querySelector('[data-project-session="canvas:progress"]').hidden`,
      ),
    );
    await evaluate(
      `window.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}))`,
    );
    assert.equal((await state()).projects[0].nodes.length, 1);
    await send();
    await waitFor("window.qaRequests.length===2");
    await nav("设置与连接");
    await waitFor(
      `!!document.querySelector('.view-settings')`,
    );
    assert(await evaluate("window.qaRequests.every(r=>!r.aborted)"));
    await mode("无限画布");
    await waitFor(
      `!document.querySelector('[data-project-session="canvas:progress"]').hidden`,
    );
    assert.equal(await evaluate("window.qaRequests.length"), 2);
    await mode("设计工作台");
    await open("另一个项目");
    assert(
      await evaluate(
        `document.querySelector('[data-project-session="workbench:workbench"]').hidden`,
      ),
    );
    await evaluate("window.qaRequests[0].finish()");
    await waitFor(
      `!document.querySelector('[data-project-session="canvas:progress"]')`,
    );
    let saved = await state();
    assert.equal(saved.projects[0].assets.length, 1);
    assert.equal(saved.projects[2].assets.length, 0);
    checks.push(
      "画布与工作台同时运行、跨模式和项目切换、隐藏画布不响应删除快捷键、后台结果归属原项目",
    );
    await open("后台对话");
    await waitFor(
      `!!document.querySelector('[data-project-session="workbench:workbench"] .request-elapsed')`,
    );
    await evaluate(
      'window.qaRequests[1].emit({stage:"generating",percent:25})',
    );
    // Real wall-clock wait crosses both former deadlines (60s server / 65s renderer).
    console.log(
      "Waiting beyond former 60/65-second limits with a real pending renderer request",
    );
    await delay(35000);
    await open("另一个项目");
    await delay(35000);
    await open("后台对话");
    await waitFor(
      `Number(document.querySelector('[data-project-session="workbench:workbench"] .request-elapsed')?.textContent.match(/[0-9]+/)?.[0])>=70`,
    );
    assert(await evaluate("window.qaRequests.every(r=>!r.aborted)"));
    assert.equal(await evaluate("window.qaRequests.length"), 2);
    await screenshot("request-after-70s");
    await open("另一个项目");
    await evaluate("window.qaRequests[1].finish()");
    await waitFor(
      `!document.querySelector('[data-project-session="workbench:workbench"]')`,
    );
    saved = await state();
    assert.equal(saved.projects[1].assets.length, 1);
    assert.equal(saved.projects[1].messages.at(-1).delivery, "complete");
    assert.equal(saved.projects[2].messages.length, 0);
    assert.equal(saved.projects[2].assets.length, 0);
    checks.push(
      "真实等待超过70秒未中断、持续显示耗时、后台完成后释放隐藏页面、不串项目",
    );
    await open("后台对话");
    await send();
    await waitFor("window.qaRequests.length===3");
    await open("另一个项目");
    await open("后台对话");
    await click(
      '[data-project-session="workbench:workbench"] button[title="停止请求"]',
    );
    await waitFor("window.qaRequests[2].aborted===true");
    assert.equal(await evaluate("window.qaRequests.length"), 3);
    checks.push("返回原项目后可主动停止，不自动重复提交");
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
