const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const foundationSmoke = process.argv.includes('--agent-foundation');
const output = path.resolve(foundationSmoke ? 'build-cache/agent-foundation-smoke' : 'build-cache/workflow-steps-smoke');
const profile = path.join(output, 'profile-' + Date.now());
app.setPath('userData', profile); app.disableHardwareAcceleration();
let win, server, services; const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evalUI = source => win.webContents.executeJavaScript(source);
async function waitFor(source) { for (let i = 0; i < 200; i++) { if (await evalUI(source)) return; await delay(100); } throw new Error('UI timeout: ' + source); }
const timer = setTimeout(() => { console.error('Coordinator UI timed out'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const calls = [];
  require('../desktop/studio-models.cjs').createStudioModels = () => ({
    summarize: async (_model, notes) => JSON.stringify(notes),
    text: async (model, prompt) => { calls.push(model.id); return prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' }) : '测试图：蓝色正方形，保留完整四边。'; },
    call: async () => { throw new Error('No generation authorized in UI smoke'); },
  });
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders: {}, web: {}, credentials: {}, shell: {}, dialog: {}, window: null, notify: event => win?.webContents.send('qa:event', event) });
  ipcMain.handle('qa:studio', async (_event, action, input) => { try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; } });
  const preload = path.join(output, 'preload.cjs');
  await fs.writeFile(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:studio',action,input),onEvent:listener=>{const handle=(_e,data)=>listener(data);ipcRenderer.on('qa:event',handle);return()=>ipcRenderer.removeListener('qa:event',handle)}},updates:{getState:async()=>({status:'unsupported',version:'qa',autoCheck:false}),onState:()=>()=>{}}});`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), configLoader: 'runner', cacheDir: path.resolve('build-cache/vite-cache'), server: { host: '127.0.0.1', port: 5217, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1440, height: 1040, show: false, webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer:', event.message); });
  await win.loadURL('http://127.0.0.1:5217/?qa=coordinator'); await waitFor('document.querySelectorAll("button").length > 10');
  const product = 'data:image/png;base64,' + (await require('sharp')({create:{width:64,height:64,channels:3,background:'#0066cc'}}).png().toBuffer()).toString('base64');
  await evalUI(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const state=initialState(),p=makeProject('项目总管验收','quick');p.mode='workbench';p.kind='decision';p.category='set';p.autoRunPaused=true;p.skillBinding={id:'custom-copy-skill',version:'v1'};p.participantModelIds=['analysis','vision','image'];p.assets=[{id:'product',name:'产品身份图',url:${JSON.stringify(product)},width:64,height:64,origin:'import',status:'source',version:1,createdAt:new Date().toISOString()}];const base={provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',concurrency:1};state.models=[{...base,id:'outside',name:'其他项目模型',modelId:'outside',category:'reasoning',capabilities:['text','vision']},{...base,id:'analysis',name:'主推理',modelId:'analysis',category:'reasoning',capabilities:['text','vision']},{...base,id:'vision',name:'视觉审核',modelId:'vision',category:'reasoning',capabilities:['text','vision']},{...base,id:'image',name:'图像生成',modelId:'image',category:'image',capabilities:['image','edit']}];state.projects=[p];state.view='workbench';state.activeProjectId=p.id;await saveWorkspace(state)})()`);
  await win.reload(); await waitFor('!!document.querySelector(".project-coordinator-chip")');
  const click = label => evalUI(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)}).click()`);
  await evalUI('document.querySelector(".project-coordinator-chip").click()'); await waitFor('!!document.querySelector(".coordinator-dialog")');
  assert.equal(await evalUI('document.querySelector(".coordinator-dialog").innerText.includes("其他项目模型")'), false);
  if (foundationSmoke) {
    await evalUI('document.querySelector(".runtime-diagnostics summary").click(); document.querySelector(".runtime-diagnostics button").click()');
    await waitFor('document.querySelectorAll(".runtime-diagnostics li").length === 9');
    assert.equal(await evalUI('document.querySelectorAll(".runtime-diagnostics li[data-status=passed]").length'), 4);
    assert.equal(await evalUI('document.querySelectorAll(".runtime-diagnostics li[data-status=pending]").length'), 1);
    assert.equal(calls.length, 0, 'local diagnostics must not call remote models');
    await evalUI('document.querySelector(".runtime-diagnostics").scrollIntoView({block:"start"})');
    await fs.writeFile(path.join(output, 'local-diagnostics.png'), (await win.webContents.capturePage()).toPNG());
    await evalUI('document.querySelector(".runtime-diagnostics summary").click()');
  }
  await evalUI(`(()=>{const s=document.querySelector('select[aria-label="独立终检"]');s.value='vision';s.dispatchEvent(new Event('change',{bubbles:true}));const t=document.querySelector('.coordinator-start textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'根据产品图制作两张主图，保留产品结构与准确文案。');t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor('!document.querySelector(".coordinator-start button").disabled');
  await fs.writeFile(path.join(output, 'coordinator-setup.png'), (await win.webContents.capturePage()).toPNG());
  await click('交给总管并读取资料');
  await waitFor('[...document.querySelectorAll(".coordinator-question")].some(e=>e.innerText.includes("制作等级"))');
  assert.equal(calls.includes('outside'), false);
  assert.match(await evalUI('document.querySelector(".coordinator-current-roles").innerText'), /独立终检 · 视觉审核/);
  assert.match(await evalUI('document.querySelector(".coordinator-overview").innerText'), /真实参考图/);
  const jobEntries = await fs.readdir(path.join(profile, 'skill-runs'));
  assert.equal(jobEntries.length, 1);
  let job = JSON.parse(await fs.readFile(path.join(profile, 'skill-runs', jobEntries[0], 'studio-job.json'), 'utf8'));
  assert.equal(job.input.skillBinding.id, 'custom-copy-skill');
  assert.equal(job.settings.reviewModelId, 'vision');
  assert.equal(job.status, 'waiting');
  await evalUI('document.querySelector(".project-coordinator-chip").click()');
  await waitFor('document.querySelector(".coordinator-overlay")?.hidden === false');
  assert.equal(await evalUI('document.querySelectorAll(".workflow-steps li").length'), 8);
  await evalUI(`(()=>{const s=document.querySelector('select[aria-label="推进方式"]');s.value='manual';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor('document.querySelector("select[aria-label=推进方式]")?.value === "manual"');
  await evalUI('document.querySelector(".workflow-steps li button").click()');
  assert.equal(await evalUI('!!document.querySelector("textarea[aria-label=步骤修订要求]")'), true);
  await evalUI('document.querySelector("textarea[aria-label=步骤修订要求]").scrollIntoView({block:"center"})');
  await delay(150);
  await fs.writeFile(path.join(output, 'steps-revision.png'), (await win.webContents.capturePage()).toPNG());
  await fs.writeFile(path.join(output, 'coordinator-running.png'), (await win.webContents.capturePage()).toPNG());
  await evalUI('document.querySelector("[aria-label=关闭项目总管]").click()');
  assert.equal(await evalUI('document.querySelector(".coordinator-overlay").hidden'), true);
  await win.reload(); await waitFor('document.querySelector(".project-coordinator-chip")?.innerText.includes("等你确认")');
  await evalUI('document.querySelector(".project-coordinator-chip").click()');
  await waitFor('[...document.querySelectorAll(".coordinator-question")].some(e=>e.innerText.includes("制作等级"))');
  assert.equal((await fs.readdir(path.join(profile, 'skill-runs'))).length, 1);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ok:true,checks:['eight visible workflow stages', 'manual progress mode', 'revision input opens', 'permanent coordinator member', 'project-only role selection', 'existing skill binding retained in decision project', 'real runner reads product pixels and waits for options without generating', 'selected reviewer bound to run', 'persisted progress and no duplicate run after reload']},null,2));
  clearTimeout(timer); await server.close(); console.log('Project coordinator UI verified.'); app.exit(0);
}).catch(async error => {
  await fs.writeFile(path.join(output,'error.txt'),error.stack);
  if (win && !win.isDestroyed()) {
    await fs.writeFile(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG());
    await fs.writeFile(path.join(output, 'failure-dom.txt'), await evalUI('document.body.innerText'));
  }
  console.error(error); clearTimeout(timer); await server?.close(); app.exit(1);
});
