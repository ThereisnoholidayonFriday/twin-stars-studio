const { app, BrowserWindow } = require("electron");
const path = require("node:path"),
  fs = require("node:fs/promises"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache", "api-settings-smoke");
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
  console.error("API settings smoke timeout");
  app.exit(1);
}, 90000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5194, strictPort: true },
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
    await window.loadURL("http://127.0.0.1:5194/?qa=api-settings");
    await waitFor(`document.querySelectorAll('button').length>10`);
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('快捷调用测试','set');p.id='quick-api';p.mode='workbench';p.autoRunPaused=true;p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.participantModelIds=['a','b'];p.activeChatModelId='a';s.projects=[p];s.models=[{id:'a',name:'长文模型',modelId:'text-a',category:'reasoning',capabilities:['text'],protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',provider:'本地测试',status:'unverified',concurrency:1},{id:'b',name:'分析模型',modelId:'text-b',category:'reasoning',capabilities:['text'],protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',provider:'本地测试',status:'unverified',concurrency:1},{id:'c',name:'图片模型',modelId:'image-c',category:'image',capabilities:['image'],protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',provider:'本地测试',status:'unverified',concurrency:1}];s.personas=[];s.view='settings';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id};await saveWorkspace(s)})()`,
    );
    await window.reload();
    await waitFor(
      `!!document.querySelector('button[aria-label="编辑 长文模型"]')`,
    );
    await evaluate(
      `(()=>{const original=window.fetch.bind(window);window.qaRequests=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return original(url,options);const body=JSON.parse(options.body),task={body};window.qaRequests.push(task);return new Promise((resolve,reject)=>{task.finish=()=>resolve(new Response(JSON.stringify({data:body.action==='models'?{ok:true,models:[{id:'text-a',name:'Text A'},{id:'text-b',name:'Text B'}],elapsedMs:20,checkedAt:new Date().toISOString()}:{ok:true,text:'测试回答已返回',elapsedMs:20,checkedAt:new Date().toISOString()}}),{headers:{'content-type':'application/json'}}));options.signal?.addEventListener('abort',()=>{task.aborted=true;reject(new DOMException('Stopped','AbortError'))});if(!window.qaHold)task.finish()})}})()`,
    );
    await click('button[aria-label="编辑 长文模型"]');
    assert.equal(
      await evaluate(`document.querySelector('.api-advanced').open`),
      false,
    );
    assert.equal(
      await evaluate(
        `document.querySelector('input[aria-label="API Key"]').type`,
      ),
      "password",
    );
    await fill('input[aria-label="API Key"]', "qa-fake-key");
    await click('button[aria-label="显示密钥"]');
    assert.equal(
      await evaluate(
        `document.querySelector('input[aria-label="API Key"]').type`,
      ),
      "text",
    );
    await click('button[aria-label="隐藏密钥"]');
    await screenshot("api-setup");
    await click(".api-advanced > summary");
    await fill('.api-advanced input[type="number"][max="32768"]', "16384");
    await click(".api-advanced > summary");
    await evaluate(
      `Array.from(document.querySelectorAll('.model-connection-actions button')).find(b=>b.textContent.includes('获取可用模型')).click()`,
    );
    await waitFor(`!!document.querySelector('.model-discovery select')`);
    await fill('input[aria-label="显示名称"]', "");
    await click('.settings-modal-footer button[type="submit"]');
    await waitFor(`!document.querySelector('.settings-modal')`);
    let saved = await state();
    assert.equal(saved.models[0].name, "text-a");
    assert.equal(saved.models[0].maxOutputTokens, 16384);
    assert(!JSON.stringify(saved).includes("qa-fake-key"));
    checks.push(
      "简洁配置、默认折叠高级项、密钥显示切换、模型列表获取、名称回填、密钥不进入项目数据",
    );
    await click('button[aria-label="编辑 text-a"]');
    await evaluate("window.qaHold=true");
    await evaluate(
      `Array.from(document.querySelectorAll('.model-connection-actions button')).find(b=>b.textContent==='测试连接').click()`,
    );
    await waitFor("window.qaRequests.length===2");
    await click('.settings-modal button[aria-label="关闭弹窗"]'); // explicit dismissal cancels only this configuration test
    await waitFor("window.qaRequests[1].aborted===true");
    await evaluate("window.qaHold=false");
    await evaluate(
      `Array.from(document.querySelectorAll('.settings-model-card button')).find(b=>b.textContent.includes('加入项目')).click()`,
    );
    await waitFor(`!!document.querySelector('.wb-composer textarea')`);
    assert(
      await evaluate(
        `!document.querySelector('.wb-composer-mode')&&!document.querySelector('.model-quick-picker')`,
      ),
    );
    await click('button[aria-label="选择项目成员"]');
    await screenshot("project-members");
    await click('button[aria-label="关闭成员选择"]');
    await evaluate(
      `(()=>{const e=document.querySelector('.wb-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'分析产品');e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
    );
    await delay(100);
    await click(".wb-send");
    await waitFor(`window.qaRequests.length===3`);
    await waitFor(
      `document.querySelector('.wb-chat-messages').textContent.includes('测试回答已返回')`,
    );
    assert.equal(await evaluate("window.qaRequests[2].body.config.id"), "a");
    assert.equal(await evaluate("window.qaRequests.length"), 3);
    checks.push(
      "配置后加入项目、移除模式和模型选择、普通问题仅自动调用一位成员",
    );
    await click('button[title="API 设置"]');
    await waitFor(
      `!!document.querySelector('button[aria-label="编辑 text-a"]')`,
    );
    await click('button[aria-label="编辑 text-a"]');
    await evaluate("window.qaHold=true");
    await evaluate(
      `Array.from(document.querySelectorAll('.model-connection-actions button')).find(b=>b.textContent==='测试连接').click()`,
    );
    await waitFor("window.qaRequests.length===4");
    // Programmatic navigation also checks retention across a settings-page departure.
    await evaluate(
      `Array.from(document.querySelectorAll('.mode-switch button')).find(b=>b.textContent.includes('设计工作台')).click()`,
    );
    await delay(300);
    assert(await evaluate("!window.qaRequests[3].aborted"));
    await evaluate("window.qaRequests[3].finish()");
    await delay(300);
    await click('button[title="API 设置"]');
    await waitFor(
      `document.querySelector('.settings-model-card').textContent.includes('测试成功')`,
    );
    checks.push("项目成员配置、连接测试切换页面不中断、测试结果可返回查看");
    window.setSize(720, 900);
    await delay(200);
    await click('button[aria-label="编辑 text-a"]');
    await screenshot("api-setup-narrow");
    assert(
      await evaluate(
        `(()=>{const r=document.querySelector('.settings-modal').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`,
      ),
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
