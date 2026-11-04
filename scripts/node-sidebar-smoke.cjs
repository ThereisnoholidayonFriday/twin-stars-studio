// Isolated Electron UI verification; model responses are local fixtures, never paid requests.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build-cache", "node-sidebar-smoke");
app.setPath("userData", path.join(output, "profile"));
app.disableHardwareAcceleration();
let server, window;
const errors = [],
  checks = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = async (source) => {
  try {
    return await window.webContents.executeJavaScript(source);
  } catch (error) {
    throw new Error(String(error) + "\nScript: " + source.slice(0, 600));
  }
};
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
async function button(text, scope = ".canvas-node-sidebar") {
  const expr = `Array.from(document.querySelector(${JSON.stringify(scope)}).querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  await waitFor(`!!(${expr})`);
  await evaluate(`(${expr}).click()`);
  await delay(150);
}
async function setValue(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`,
  );
  await delay(100);
}
async function state() {
  await evaluate(
    `new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`,
  );
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function select(id, shift = false) {
  await evaluate(
    `(()=>{const e=document.querySelector('[data-id="${id}"]');e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,shiftKey:${shift}}));e.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,shiftKey:${shift}}));e.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:${shift}}));})()`,
  );
  await delay(150);
}
async function screenshot(name) {
  window.webContents.invalidate();
  await delay(250);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await window.webContents.capturePage()).toPNG(),
  );
}
async function idle() {
  await waitFor(
    `!document.querySelector('.canvas-execution-controls button svg.lucide-square')`,
  );
  await delay(150);
}
async function mockModels() {
  await evaluate(
    `(()=>{const real=window.fetch.bind(window);window.qaCalls=[];window.qaFail=false;window.fetch=async(url,options)=>{if(String(url)==='/api/studio/model'){const body=JSON.parse(options.body);window.qaCalls.push(body);await new Promise(r=>setTimeout(r,100));if(window.qaFail)return new Response(JSON.stringify({data:{ok:false,error:'QA 模型失败'}}));if(body.action==='chat')return new Response(JSON.stringify({data:{ok:true,text:'明亮室内，自然光，保留产品结构。',elapsedMs:100}}));const c=document.createElement('canvas'),size=(body.size||'1024x1024').split('x').map(Number);c.width=size[0];c.height=size[1];const ctx=c.getContext('2d');ctx.fillStyle='#d3e3f0';ctx.fillRect(0,0,c.width,c.height);return new Response(JSON.stringify({data:{ok:true,images:[c.toDataURL()],elapsedMs:100}}));}return real(url,options)}})()`,
  );
}
const timeout = setTimeout(() => {
  console.error("Node sidebar smoke timed out");
  app.exit(1);
}, 180000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      server: { host: "127.0.0.1", port: 5191, strictPort: true },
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
      if (
        event.level === "error" &&
        !event.message.startsWith("ResizeObserver loop")
      )
        errors.push(event.message);
    });
    await window.loadURL("http://127.0.0.1:5191/?qa=node-sidebar-smoke");
    await waitFor(`document.querySelectorAll('button').length>10`);
    await evaluate(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');
    const s=initialState(),p=makeProject('节点侧栏验证','quick'),other=makeProject('复用目标','quick');
    const n=(id,kind,label,x,y,extra={})=>({id,type:'studio',position:{x,y},data:{kind,label,...extra}});
    p.id='sidebar';p.mode='canvas';p.autoRunPaused=true;p.tasks=[];p.messages=[];p.viewport={x:40,y:40,zoom:.8};
    p.assets=[{id:'a1',name:'产品参考',url:'/images/chair.jpg',width:1400,height:2103,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()},{id:'a2',name:'场景结果',url:'/images/interior.jpg',width:1600,height:1000,version:1,status:'draft',origin:'canvas',prompt:'旧版本实际生成提示词',createdAt:new Date().toISOString()}];
    p.nodes=[n('img','image','产品参考',0,0,{...p.assets[0],assetId:'a1'}),n('result','result','场景结果',350,0,{url:'/images/interior.jpg',assetId:'a2',width:1600,height:1000}),n('text','prompt','创作提示词',0,620,{prompt:'柔和自然光'}),n('text2','prompt','补充描述',360,620,{prompt:'浅色背景'}),n('collect','generate','图片收集',740,0,{operation:'image-collect'}),n('select','generate','图片筛选',740,350,{operation:'image-select'}),n('join','generate','文本拼接',740,700,{operation:'text-join',prompt:'保留产品结构',params:{separator:'paragraph',deduplicate:true}}),{...n('group','group','图片组',1150,0),style:{width:650,height:480}}, {...n('child','image','组内参考',30,60,{url:'/images/chair.jpg',width:1400,height:2103}),parentId:'group'},n('producer','generate','原生成节点',1150,600,{operation:'generate',prompt:'来源最新草稿'})];
    p.edges=[['img','collect'],['result','collect'],['img','select'],['result','select'],['text','join'],['text2','join'],['producer','result']].map(([source,target],i)=>({id:'e'+i,source,target}));
    s.projects=[p,other];s.models=[];s.view='canvas';s.activeMode='canvas';s.activeProjectId=p.id;s.lastProjectByMode={canvas:p.id};await saveWorkspace(s);
  })()`);
    await window.reload();
    await waitFor(`document.querySelectorAll('.react-flow__node').length===10`);
    await mockModels();
    assert.equal(
      await evaluate("!!document.querySelector('[title=\"插入工作流模板\"]')"),
      false,
    );
    await button("节点", ".canvas-tools");
    const palette = await evaluate(
      "document.querySelector('.canvas-node-menu, .canvas-palette')?.textContent || document.querySelector('[aria-label=\"搜索节点功能\"]').parentElement.parentElement.textContent",
    );
    for (const label of [
      "图片收集",
      "图片筛选",
      "色彩调整",
      "图片放大",
      "裁剪",
      "旋转图片",
      "图片拆分",
      "分层拆解",
      "宫格排版",
      "多尺寸出图",
      "参考图创作",
      "工作流模板",
    ])
      assert(!palette.includes(label), label + " should not be offered");
    assert(palette.includes("调整尺寸"));
    await screenshot("available-node-menu");
    await button("节点", ".canvas-tools");
    checks.push("节点菜单移除指定功能与模板，旧项目节点正常加载");
    assert.equal(
      await evaluate(`!!document.querySelector('.canvas-node-sidebar')`),
      false,
    );
    await select("img");
    assert(await evaluate(`!!document.querySelector('.canvas-node-sidebar')`));
    assert.equal(
      await evaluate(
        `document.querySelectorAll('[data-id="img"] .studio-picture-tools button').length`,
      ),
      3,
    );
    for (const tab of ["快速编辑", "提示词修改", "提示词记录", "常用"])
      await button(tab);
    assert.equal(await evaluate(`window.qaCalls.length`), 0);
    await button("自动反推提示词");
    await idle();
    assert.equal(await evaluate(`window.qaCalls.length`), 0);
    assert(
      (await state()).projects[0].nodes.some((n) => n.data.executionFailed),
    );
    await click('[aria-label="关闭节点侧栏"]');
    assert.equal(
      (await state()).projects[0].nodes.find((n) => n.id === "img").selected,
      true,
    );
    await select("img");
    await evaluate(
      `window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
    );
    await delay(100);
    assert.equal(
      await evaluate(`!!document.querySelector('.canvas-node-sidebar')`),
      false,
    );
    assert(
      (await state()).projects[0].nodes.find((n) => n.id === "img").selected,
    );
    await select("img");
    await select("result", true);
    assert(
      await evaluate(
        `document.querySelector('.canvas-node-sidebar h2').textContent.includes('2')`,
      ),
    );
    await select("img");
    await click('[aria-label="打开画布对话"]');
    assert(
      await evaluate(
        `!!document.querySelector('.canvas-assistant')&&!document.querySelector('.canvas-node-sidebar')`,
      ),
    );
    await select("img");
    assert(
      await evaluate(
        `!document.querySelector('.canvas-assistant')&&!!document.querySelector('.canvas-node-sidebar')`,
      ),
    );
    await click('[aria-label="切换参数面板"]');
    assert(
      await evaluate(
        `!!document.querySelector('.canvas-inspector')&&!document.querySelector('.canvas-node-sidebar')`,
      ),
    );
    await select("img");
    await screenshot("image-common");
    checks.push(
      "选择、关闭、Esc 保留选择、多选、面板互斥、原按钮保留、未配置模型不请求",
    );
    await button("提示词修改");
    await setValue('[aria-label="图片提示词"]', "明亮产品，保留结构");
    await button("保存提示词版本");
    await button("提示词记录");
    assert(
      await evaluate(
        `document.querySelector('.cns-body').textContent.includes('明亮产品，保留结构')`,
      ),
    );
    await click(".cns-more summary");
    await button("收藏到公共资产库");
    await button("收藏到公共资产库");
    const beforeDelete = await state();
    assert.equal(beforeDelete.sharedAssets.length, 1);
    await button("删除节点");
    assert(!(await state()).projects[0].nodes.some((n) => n.id === "img"));
    assert.equal(
      (await state()).projects[0].assets.length,
      beforeDelete.projects[0].assets.length,
    );
    await evaluate(
      `document.activeElement?.blur();document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))`,
    );
    await delay(150);
    assert((await state()).projects[0].nodes.some((n) => n.id === "img"));
    await select("result");
    assert(
      await evaluate(
        `document.querySelector('.cns-body').textContent.includes('旧版本实际生成提示词')`,
      ),
    );
    await button("定位来源：原生成节点");
    assert.equal(
      await evaluate(`!!document.querySelector('.canvas-node-sidebar')`),
      false,
    );
    checks.push(
      "提示词记录、重复收藏、删除保留素材、撤销、生成结果显示真实提示词及定位来源",
    );
    await select("text");
    await setValue('[aria-label="文本与提示词内容"]', "柔和自然光，真实材质");
    await button("保存版本");
    assert.equal(
      (await state()).projects[0].nodes.find((n) => n.id === "text").data
        .prompt,
      "柔和自然光，真实材质",
    );
    await select("collect");
    assert.equal(
      await evaluate(`document.querySelectorAll('.cns-image-row').length`),
      2,
    );
    await button("执行收集");
    await idle();
    let p = (await state()).projects[0];
    assert(p.edges.filter((e) => e.source === "collect").length === 2);
    await click('[aria-label="移除输入 产品参考"]');
    assert.equal(
      await evaluate(`document.querySelectorAll('.cns-image-row').length`),
      1,
    );
    await button("添加图片输入");
    await button("产品参考", ".canvas-ref-picker");
    await button("应用 2 张参考", ".canvas-ref-picker");
    assert.equal(
      await evaluate(`document.querySelectorAll('.cns-image-row').length`),
      2,
    );
    await select("select");
    await button("场景结果", ".cns-images");
    await button("执行筛选");
    await idle();
    p = (await state()).projects[0];
    assert.equal(
      p.nodes.find((n) => n.id === "select").data.primaryReferenceId,
      "result",
    );
    assert(
      p.nodes.some(
        (n) =>
          n.data.sourceOperation === "image-select" &&
          n.data.url === "/images/interior.jpg",
      ),
    );
    await select("join");
    assert(
      (
        await evaluate(
          `document.querySelector('[aria-label="拼接预览"]').value`,
        )
      ).includes("浅色背景"),
    );
    await button("执行拼接");
    await idle();
    p = (await state()).projects[0];
    assert(
      p.nodes.some(
        (n) =>
          n.data.label === "拼接结果" && n.data.prompt.includes("保留产品结构"),
      ),
    );
    await select("group");
    assert.equal(
      await evaluate(`document.querySelectorAll('.cns-image-row').length`),
      1,
    );
    await button("折叠图片组");
    await button("展开图片组");
    await button("解除分组，保留图片");
    p = (await state()).projects[0];
    assert(!p.nodes.some((n) => n.id === "group"));
    assert.equal(p.nodes.find((n) => n.id === "child").parentId, undefined);
    checks.push(
      "文本编辑同步、收集、单图筛选、拼接预览与执行、图片组折叠与解除",
    );
    await select("img");
    await button("快速编辑");
    assert.deepEqual(
      await evaluate(
        "Array.from(document.querySelectorAll('.cns-segments button')).map(b=>b.textContent.trim())",
      ),
      ["调整尺寸"],
    );
    await button("执行调整尺寸");
    await idle();
    p = (await state()).projects[0];
    assert(
      p.nodes.some(
        (n) =>
          n.data.sourceOperation === "resize" && n.data.url.startsWith("data:"),
      ),
    );
    assert.equal(
      p.nodes.find((n) => n.id === "img").data.url,
      "/images/chair.jpg",
    );
    await screenshot("image-quick-edit");
    checks.push("快速编辑仅保留尺寸调整，生成新图并保留原图");
    await button("打开图层编辑器");
    await waitFor(`!!document.querySelector('.editor-overlay')`);
    await click('[aria-label="关闭图片编辑器"]');
    checks.push("旧收集节点输入增删与图层编辑入口");
    // Add fixture models to the isolated database, then reload as an application restart.
    await state();
    await evaluate(
      `(async()=>{const m=await import('/src/storage.ts'),s=await m.loadWorkspace();const base={provider:'custom',protocol:'openai',baseUrl:'http://127.0.0.1:9/v1',modelId:'qa-only',status:'unverified',concurrency:1};s.models=[{...base,id:'qa-text',name:'QA 视觉模型',category:'reasoning',capabilities:['text','vision']},{...base,id:'qa-image',name:'QA 图像模型',category:'image',capabilities:['image','edit']}];s.projects[0].participantModelIds=['qa-text','qa-image'];await m.saveWorkspace(s)})()`,
    );
    await window.reload();
    await waitFor(`!!document.querySelector('[data-id="img"]')`);
    await mockModels();
    await select("img");
    await button("提示词记录");
    assert(
      await evaluate(
        `document.querySelector('.cns-body').textContent.includes('明亮产品，保留结构')`,
      ),
    );
    await button("常用");
    await button("自动反推提示词");
    await waitFor(
      `document.querySelector('.cns-body')?.textContent.includes('最近的提示词结果')`,
    );
    assert.equal(await evaluate(`window.qaCalls[0].action`), "chat");
    await button("载入提示词修改");
    await button("生成新版本");
    await idle();
    p = (await state()).projects[0];
    assert(
      p.nodes.some(
        (n) =>
          n.data.kind === "result" &&
          n.data.prompt === "明亮室内，自然光，保留产品结构。" &&
          !n.data.stale,
      ),
    );
    await button("常用");
    await button("替换画面中的产品");
    await setValue('[aria-label="产品参考图"]', "result");
    await button("执行产品替换");
    await idle();
    assert(
      await evaluate(
        `window.qaCalls.at(-1).prompt.includes('第 1 张是产品参考')`,
      ),
    );
    assert.equal(await evaluate(`window.qaCalls.at(-1).images.length`), 2);
    await evaluate(`window.qaFail=true`);
    await button("提示词修改");
    await button("生成新版本");
    await idle();
    assert(
      (await state()).projects[0].nodes.some(
        (n) =>
          n.data.executionFailed &&
          String(n.data.executionMessage).includes("QA 模型失败"),
      ),
    );
    await screenshot("image-prompt");
    checks.push(
      "重启保留记录、反推与生图模型链路、产品替换双图顺序、失败提示（本地模拟响应）",
    );
    window.setSize(1024, 768);
    await delay(200);
    await screenshot("compact");
    assert(
      await evaluate(
        `(()=>{const e=document.querySelector('.canvas-node-sidebar'),r=e.getBoundingClientRect();return getComputedStyle(e).position==='absolute'&&r.right<=innerWidth&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.right-30,r.bottom-80))})()`,
      ),
    );
    await evaluate(
      `document.querySelector('.react-flow__pane').dispatchEvent(new MouseEvent('click',{bubbles:true}))`,
    );
    await delay(100);
    assert.equal(
      await evaluate(`!!document.querySelector('.canvas-node-sidebar')`),
      false,
    );
    checks.push("窄窗口抽屉及点击空白关闭");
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
