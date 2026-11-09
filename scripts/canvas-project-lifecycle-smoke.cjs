// Run with: node node_modules/electron/cli.js scripts/canvas-project-lifecycle-smoke.cjs
// Uses synthetic data and port 5243; run these canvas audit scripts sequentially.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  output = path.join(root, "build-cache/canvas-session-audit");
app.setPath("userData", path.join(output, "profile-" + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const errors = [],
  checks = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = (code) => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 200; i++) {
    if (await evaluate(code)) return;
    await delay(100);
  }
  throw new Error("UI timeout: " + code);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(150);
}
async function button(text, scope = "body") {
  const query = `Array.from(document.querySelector(${JSON.stringify(scope)}).querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
  await waitFor(`!!(${query})`);
  await evaluate(`(${query}).click()`);
  await delay(150);
}
async function menu(name, action) {
  await click(`.sidebar summary[aria-label="管理${name}"]`);
  await button(action, ".lifecycle-menu-floating");
}
async function state() {
  await evaluate(
    `new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`,
  );
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function screenshot(name) {
  await delay(200);
  await fs.writeFile(
    path.join(output, name + ".png"),
    (await win.webContents.capturePage()).toPNG(),
  );
}
async function fill(selector, value) {
  await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await delay(150);
}
const timer = setTimeout(() => {
  console.error("lifecycle smoke timed out");
  app.exit(1);
}, 120000);
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(output, { recursive: true });
    const { createServer } = await import("vite");
    server = await createServer({
      root,
      cacheDir: path.join(output, "vite-cache"),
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
        backgroundThrottling: false,
        offscreen: true,
      },
    });
    win.webContents.on("console-message", (e) => {
      if (e.level === "error" && !e.message.startsWith("ResizeObserver loop"))
        errors.push(e.message);
    });
    await win.loadURL("http://127.0.0.1:5243/?qa=canvas-session-audit");
    await waitFor(`document.querySelectorAll('button').length>10`);
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts'),{normalizeProject,addCanvas}=await import('/src/projectCanvases.ts'),{addConversation}=await import('/src/projectConversations.ts');const s=initialState();let a=makeProject('管理验收 A','fine'),b=makeProject('管理验收 B','fine');a.id='manage-a';b.id='manage-b';for(const p of [a,b]){p.autoRunPaused=true;p.nodes=[];p.edges=[];p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.viewport={x:30,y:40,zoom:1}}a=normalizeProject(a);a=addCanvas(a,'child-canvas','详情子画布');a=addConversation(a,'child-chat','创意子对话');a.activeCanvasId=a.canvases[0].id;a.canvases[1].nodes=[{id:'kept-node',type:'studio',position:{x:100,y:60},data:{kind:'prompt',label:'保留节点',prompt:'保留子画布完整内容'}}];a.conversations[0].messages=[{id:'kept-msg',role:'user',text:'保留子对话内容',time:'now'}];s.projects=[a,normalizeProject(b)];s.activeProjectId=a.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=false;s.models=[];await saveWorkspace(s)})()`,
    );
    await win.reload();
    await waitFor(`!!document.querySelector('.project-tree-child')`);
    assert.equal(
      await evaluate(
        `document.querySelectorAll('.project-tree-child > .lifecycle-menu').length`,
      ),
      4,
    );
    console.log("fixture loaded");
    await menu("项目 管理验收 B", "置顶");
    await waitFor(`!!document.querySelector('.project-tree-title')`);
    assert.equal(
      await evaluate(
        `document.querySelector('.project-tree-title').textContent.includes('管理验收 B')`,
      ),
      true,
    );
    console.log("project pin passed");
    await menu("画布 详情子画布", "置顶");
    assert.equal(
      await evaluate(
        `Array.from(document.querySelectorAll('.project-tree')).find(e=>e.textContent.includes('管理验收 A')).querySelector('.project-tree-child').textContent.includes('详情子画布')`,
      ),
      true,
    );
    await menu("画布 默认画布", "重命名");
    await fill('input[aria-label="画布名称"]', "主画布新名称");
    await evaluate(
      `document.querySelector('input[aria-label="画布名称"]').dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
    );
    await waitFor(
      `document.querySelector('.sidebar').textContent.includes('主画布新名称')`,
    );
    checks.push("项目置顶、跨类型子项目置顶、默认画布三点菜单及重命名");
    console.log("pin and rename passed");
    await menu("画布 主画布新名称", "归档");
    await waitFor(`!!document.querySelector('.project-tree-retained')`);
    let saved = await state(),
      a = saved.projects.find((p) => p.id === "manage-a");
    assert(a.canvases[0].archivedAt);
    assert.equal(a.activeCanvasId, "child-canvas");
    assert.equal(a.archivedAt, undefined);
    await click(".project-tree-retained > summary");
    await screenshot("archived-default-and-pinned-child");
    await menu("画布 主画布新名称", "恢复到使用中");
    a = (await state()).projects.find((p) => p.id === "manage-a");
    assert.equal(a.canvases[0].archivedAt, undefined);
    await menu("对话 创意子对话", "移到回收站");
    await click(".project-tree-retained > summary");
    await menu("对话 创意子对话", "恢复到使用中");
    a = (await state()).projects.find((p) => p.id === "manage-a");
    assert.equal(a.conversations[0].messages[0].text, "保留子对话内容");
    assert.equal(a.conversations[0].deletedAt, undefined);
    checks.push(
      "默认画布归档独立于父项目、自动切换可用画布、归档恢复和子对话回收站恢复保留内容",
    );
    await menu("画布 详情子画布", "移到回收站");
    await click(".project-tree-retained > summary");
    await menu("画布 详情子画布", "彻底删除");
    await button("取消", ".lifecycle-confirm");
    a = (await state()).projects.find((p) => p.id === "manage-a");
    assert(a.canvases.some((c) => c.id === "child-canvas"));
    await menu("画布 详情子画布", "彻底删除");
    await button("彻底删除", ".lifecycle-confirm");
    a = (await state()).projects.find((p) => p.id === "manage-a");
    assert(!a.canvases.some((c) => c.id === "child-canvas"));
    assert(a.conversations.some((c) => c.id === "child-chat"));
    checks.push("子画布彻底删除确认与取消、删除不影响其他子项目");
    await win.reload();
    await waitFor(`!!document.querySelector('.project-tree-title')`);
    assert(
      await evaluate(
        `document.querySelector('.project-tree-title').textContent.includes('管理验收 B')`,
      ),
    );
    await click(".project-tree-title"); // expand B then verify its child is manageable
    await screenshot("persisted-project-library");
    saved = await state();
    a = saved.projects.find((p) => p.id === "manage-a");
    assert.equal(a.canvases[0].name, "主画布新名称");
    assert(saved.projects.find((p) => p.id === "manage-b").pinnedAt);
    assert.equal(saved.sidebarCollapsed, false);
    checks.push("重启保留项目置顶/名称/删除状态；画布打开保留项目库可见");
    await evaluate(
      `(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts'),{normalizeProject,addCanvas}=await import('/src/projectCanvases.ts');const s=initialState();let p=makeProject('共享引用验收','fine');p.id='shared-reference-audit';p.nodes=[];p.edges=[];p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.designSets=[];p.autoRunPaused=true;const c=document.createElement('canvas');c.width=2;c.height=2;const url=c.toDataURL(),time=new Date().toISOString();p.assets=['仍被子画布引用','无引用素材'].map((name,index)=>({id:'reference-asset-'+index,name,url,width:2,height:2,version:1,status:'source',origin:'import',createdAt:time,deletedAt:time}));p=addCanvas(normalizeProject(p),'retained-child','已归档子画布');p.canvases[1].archivedAt=time;p.canvases[1].nodes=[{id:'retained-image',type:'studio',position:{x:0,y:0},data:{kind:'image',label:'引用图片',assetId:p.assets[0].id,url}}];p.activeCanvasId=p.canvases[0].id;s.projects=[p];s.activeProjectId=p.id;s.activeMode='canvas';s.view='assets';s.sidebarCollapsed=false;s.models=[];await saveWorkspace(s)})()`,
    );
    await win.reload();
    await click('[aria-label="打开项目素材 共享引用验收"]');
    await click(".library-page .lifecycle-tabs button:nth-child(3)");
    const assetMenu = async (name, action) => {
      const label = `管理素材 ${name}`;
      await click(`summary[aria-label="${label}"]`);
      await button(
        action,
        `.asset-library-card:has(summary[aria-label="${label}"])`,
      );
    };
    await assetMenu("仍被子画布引用", "彻底删除");
    await button("彻底删除", ".lifecycle-confirm");
    await waitFor(`document.body.textContent.includes('素材仍被画布节点引用')`);
    assert.equal((await state()).projects[0].assets.length, 2);
    await assetMenu("无引用素材", "彻底删除");
    await button("彻底删除", ".lifecycle-confirm");
    assert.equal((await state()).projects[0].assets.length, 1);
    await assetMenu("仍被子画布引用", "恢复到使用中");
    await click(".library-page .lifecycle-tabs button:nth-child(1)");
    await waitFor(`!!document.querySelector('.asset-library-card')`);
    saved = await state();
    assert.equal(saved.projects[0].assets[0].deletedAt, undefined);
    assert.equal(
      saved.projects[0].canvases[1].nodes[0].data.assetId,
      saved.projects[0].assets[0].id,
    );
    checks.push(
      "素材回收站阻止彻底删除仍被归档子画布引用的共享图片；无引用素材可删除，被引用素材可恢复",
    );
    assert.deepEqual(errors, []);
    const report = { ok: true, paidCalls: 0, checks, errors };
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
    clearTimeout(timer);
    win.destroy();
    app.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(
        { ok: false, error: String(error), checks, errors },
        null,
        2,
      ),
    );
    if (win) await screenshot("failure").catch(() => {});
    clearTimeout(timer);
    win?.destroy();
    app.exit(1);
  });
