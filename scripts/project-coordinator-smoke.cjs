const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/project-coordinator-smoke');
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
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5210, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1440, height: 1040, show: false, webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  await win.loadURL('http://127.0.0.1:5210/?qa=coordinator'); await waitFor('document.querySelectorAll("button").length > 10');
  const product = 'data:image/png;base64,' + (await require('sharp')({create:{width:64,height:64,channels:3,background:'#0066cc'}}).png().toBuffer()).toString('base64');
  await evalUI(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const state=initialState(),p=makeProject('项目总管验收','quick');p.mode='workbench';p.autoRunPaused=true;p.skillBinding={id:'custom-copy-skill',version:'v1'};p.participantModelIds=['analysis','vision','image'];p.assets=[{id:'product',name:'产品身份图',url:${JSON.stringify(product)},width:64,height:64,origin:'import',status:'source',version:1,createdAt:new Date().toISOString()}];const base={provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',concurrency:1};state.models=[{...base,id:'outside',name:'其他项目模型',modelId:'outside',category:'reasoning',capabilities:['text','vision']},{...base,id:'analysis',name:'主推理',modelId:'analysis',category:'reasoning',capabilities:['text','vision']},{...base,id:'vision',name:'视觉审核',modelId:'vision',category:'reasoning',capabilities:['text','vision']},{...base,id:'image',name:'图像生成',modelId:'image',category:'image',capabilities:['image','edit']}];state.projects=[p];state.view='workbench';state.activeProjectId=p.id;await saveWorkspace(state)})()`);
  await win.reload(); await waitFor('!!document.querySelector(".project-coordinator-chip")');
  const click = label => evalUI(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)}).click()`);
  await evalUI('document.querySelector(".project-coordinator-chip").click()'); await waitFor('!!document.querySelector(".coordinator-dialog")');
  assert.equal(await evalUI('document.querySelector(".coordinator-dialog").innerText.includes("其他项目模型")'), false);
  await evalUI(`(()=>{const s=document.querySelector('select[aria-label="独立终检"]');s.value='vision';s.dispatchEvent(new Event('change',{bubbles:true}));const t=document.querySelector('.coordinator-start textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'根据产品图制作两张主图，保留产品结构与准确文案。');t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor('!document.querySelector(".coordinator-start button").disabled');
  await fs.writeFile(path.join(output, 'coordinator-setup.png'), (await win.webContents.capturePage()).toPNG());
  await click('交给总管并读取资料');
  await waitFor('document.querySelector(".skill-confirm")?.innerText.includes("确认本项目的执行选项")');
  assert.equal(calls.includes('outside'), false);
  assert.match(await evalUI('document.querySelector(".coordinator-current-roles").innerText'), /独立终检 · 视觉审核/);
  assert.match(await evalUI('document.querySelector(".coordinator-overview").innerText'), /真实参考图/);
  const jobEntries = await fs.readdir(path.join(profile, 'skill-runs'));
  assert.equal(jobEntries.length, 1);
  let job = JSON.parse(await fs.readFile(path.join(profile, 'skill-runs', jobEntries[0], 'studio-job.json'), 'utf8'));
  assert.equal(job.input.skillBinding.id, 'custom-copy-skill');
  assert.equal(job.settings.reviewModelId, 'vision');
  assert.equal(job.status, 'waiting');
  await fs.writeFile(path.join(output, 'coordinator-running.png'), (await win.webContents.capturePage()).toPNG());
  await evalUI('document.querySelector("[aria-label=关闭项目总管]").click()');
  assert.equal(await evalUI('document.querySelector(".coordinator-overlay").hidden'), true);
  await win.reload(); await waitFor('document.querySelector(".project-coordinator-chip")?.innerText.includes("等你确认")');
  await evalUI('document.querySelector(".project-coordinator-chip").click()');
  await waitFor('document.querySelector(".skill-confirm")?.innerText.includes("确认本项目的执行选项")');
  assert.equal((await fs.readdir(path.join(profile, 'skill-runs'))).length, 1);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ok:true,checks:['permanent coordinator member', 'project-only role selection', 'custom skill retained in generic project', 'real runner reads product pixels and waits for options without generating', 'selected reviewer bound to run', 'persisted progress and no duplicate run after reload']},null,2));
  clearTimeout(timer); await server.close(); console.log('Project coordinator UI verified.'); app.exit(0);
}).catch(async error => { await fs.writeFile(path.join(output,'error.txt'),error.stack); console.error(error); clearTimeout(timer); await server?.close(); app.exit(1); });
