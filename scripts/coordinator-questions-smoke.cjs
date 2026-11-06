const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/coordinator-questions-smoke');
const profile = path.join(output, 'profile-' + Date.now());
app.setPath('userData', profile); app.disableHardwareAcceleration();
let win, server, services; const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let releaseReading, firstReading = true;
const readingGate = new Promise(resolve => { releaseReading = resolve; });
const evalUI = async source => {try{return await win.webContents.executeJavaScript(source)}catch(error){throw new Error(error.message+'\nUI source: '+source)}};
async function waitFor(source) { for (let i = 0; i < 600; i++) { if (await evalUI('(()=>{try{return '+source+'}catch{return false}})()')) return; await delay(100); } throw new Error('UI timeout: ' + source); }
const timer = setTimeout(() => { console.error('Coordinator UI timed out'); app.exit(1); }, 240000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const calls = [];
  require('../desktop/studio-models.cjs').createStudioModels = () => ({
    summarize: async (_model, notes) => JSON.stringify(notes),
    text: async (model, prompt, _images, _signal, _system, onProgress) => { calls.push(model.id); await onProgress?.({stage:'requesting'}); if (process.argv.includes('--unified') && firstReading) {firstReading=false; await readingGate;} return prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' }) : '测试图：蓝色正方形，保留完整四边。'; },
    call: async () => { throw new Error('No generation authorized in UI smoke'); },
  });
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders: {}, web: {}, credentials: {}, shell: {}, dialog: {}, window: null, notify: event => win?.webContents.send('qa:event', event) });
  ipcMain.handle('qa:studio', async (_event, action, input) => { try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; } });
  const preload = path.join(output, 'preload.cjs');
  await fs.writeFile(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:studio',action,input),onEvent:listener=>{const handle=(_e,data)=>listener(data);ipcRenderer.on('qa:event',handle);return()=>ipcRenderer.removeListener('qa:event',handle)}},updates:{getState:async()=>({status:'unsupported',version:'qa',autoCheck:false}),onState:()=>()=>{}}});`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5210, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1440, height: 1040, show: false, webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  await win.loadURL('http://127.0.0.1:5210/?qa=coordinator'); await waitFor('document.querySelectorAll("button").length > 10');
  await waitFor('document.body.innerText.includes("已保存到本机")');
  await delay(700);
  const product = 'data:image/png;base64,' + (await require('sharp')({create:{width:64,height:64,channels:3,background:'#0066cc'}}).png().toBuffer()).toString('base64');
  await evalUI(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const state=initialState(),p=makeProject('项目总管验收','quick');p.mode='workbench';p.autoRunPaused=true;p.skillBinding={id:'custom-copy-skill',version:'v1'};p.participantModelIds=['analysis','vision','image'];p.assets=[{id:'product',name:'产品身份图',url:${JSON.stringify(product)},width:64,height:64,origin:'import',status:'source',version:1,createdAt:new Date().toISOString()}];const base={provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',concurrency:1};state.models=[{...base,id:'outside',name:'其他项目模型',modelId:'outside',category:'reasoning',capabilities:['text','vision']},{...base,id:'analysis',name:'主推理',modelId:'analysis',category:'reasoning',capabilities:['text','vision']},{...base,id:'vision',name:'视觉审核',modelId:'vision',category:'reasoning',capabilities:['text','vision']},{...base,id:'image',name:'图像生成',modelId:'image',category:'image',capabilities:['image','edit']}];state.projects=[p];state.view='workbench';state.activeProjectId=p.id;await saveWorkspace(state)})()`);
  await win.reload(); await waitFor('!!document.querySelector(".project-coordinator-chip")');
  const click = label => evalUI(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)}).click()`);
  await evalUI('document.querySelector(".project-coordinator-chip").click()'); await waitFor('!!document.querySelector(".coordinator-dialog")');
  assert.equal(await evalUI('document.querySelector(".coordinator-dialog").innerText.includes("其他项目模型")'), false);
  if (process.argv.includes('--unified')) {
    assert.equal(await evalUI('!!document.querySelector(".wb-project-actions")'),false);
    await click('资料与制作');
    await waitFor('!!document.querySelector(".coordinator-dialog .wb-workspace")');
    assert.equal(await evalUI('document.querySelectorAll(".coordinator-dialog .wb-stages button").length'),6);
    await evalUI(`(()=>{const select=document.querySelector('.coordinator-dialog .wb-brief-grid select');select.value='独立站';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await click('项目选项'); await waitFor('!!document.querySelector(".wb-options-modal")');
    assert.equal(await evalUI(`(()=>{const box=document.querySelector('.wb-options-modal').getBoundingClientRect();return !!document.elementFromPoint(box.x+box.width/2,box.y+40)?.closest('.wb-options-modal')})()`),true);
    await evalUI('document.querySelector("[aria-label=关闭项目选项]").click()');
    await click('项目记忆'); await waitFor('!!document.querySelector(".project-memory-dialog[open]")');
    await evalUI('document.querySelector("[aria-label=关闭项目记忆]").click()');
    await waitFor('!document.querySelector(".project-memory-dialog")');
    await evalUI('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    await fs.writeFile(path.join(output,'unified-workspace.png'),(await win.webContents.capturePage()).toPNG());
    await click('执行与调度');
  }
  await evalUI(`(()=>{const s=document.querySelector('select[aria-label="独立终检"]');s.value='vision';s.dispatchEvent(new Event('change',{bubbles:true}));const t=document.querySelector('.coordinator-start textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'根据产品图制作两张主图，保留产品结构与准确文案。');t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor('!document.querySelector(".coordinator-start button").disabled');
  await fs.writeFile(path.join(output, 'coordinator-setup.png'), (await win.webContents.capturePage()).toPNG());
  await click('交给总管并读取资料');
  if (process.argv.includes('--unified')) {
    await waitFor('document.querySelector(".coordinator-activity")?.innerText.includes("等待模型返回")');
    await evalUI('document.querySelector(".project-coordinator-chip").click()');
    await waitFor('document.querySelector(".coordinator-overlay")?.hidden === false');
    assert.match(await evalUI('document.querySelector(".coordinator-overview").innerText'),/1 张/);
    assert.match(await evalUI('document.querySelector(".coordinator-activity").innerText'),/请求已发出/);
    await evalUI('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    await fs.writeFile(path.join(output,'live-reading.png'),(await win.webContents.capturePage()).toPNG());
    releaseReading();
    await evalUI('document.querySelector("[aria-label=关闭项目总管]").click()');
  }
  await waitFor('document.querySelector(".wb-chat-messages .coordinator-question")?.innerText.includes("本项目采用哪个制作等级")');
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
  await waitFor('document.querySelector(".wb-chat-messages .coordinator-question")?.innerText.includes("本项目采用哪个制作等级")');
  assert.equal((await fs.readdir(path.join(profile, 'skill-runs'))).length, 1);
  await evalUI('document.querySelector("[aria-label=关闭项目总管]").click()');
  const select = index => evalUI('document.querySelectorAll(".wb-chat-messages .coordinator-question .cq-option")['+index+'].click()');
  const cardText = 'document.querySelector(".wb-chat-messages .coordinator-question").innerText';
  await select(2); await waitFor(cardText+'.includes("哪个生图路径")');
  await evalUI('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await fs.writeFile(path.join(output,'question-route.png'),(await win.webContents.capturePage()).toPNG());
  await select(0); await waitFor(cardText+'.includes("怎样比较")');
  await evalUI('document.querySelector(".wb-chat-messages [aria-label=上一题]").click()');
  assert.match(await evalUI('document.querySelector(".wb-chat-messages .cq-option.selected").innerText'),/软件生图/);
  await win.reload(); await waitFor(cardText+'.includes("哪个生图路径")');
  assert.match(await evalUI('document.querySelector(".wb-chat-messages .cq-option.selected").innerText'),/软件生图/);
  await select(0); await select(0); await select(0); await select(0);
  await waitFor(cardText+'.includes("公开关键词")');
  await evalUI('(()=>{const el=document.querySelector(".wb-chat-messages [aria-label=公开搜索关键词]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"蓝色收纳 设计");el.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector(".wb-chat-messages .cq-note-toggle").click();})()');
  await evalUI('(()=>{const el=document.querySelector(".wb-chat-messages [aria-label=补充要求]");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,"保持蓝色产品，不增加额外文案。");el.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await evalUI('[...document.querySelectorAll(".wb-chat-messages button")].find(b=>b.innerText.includes("查看我的选择")).click()');
  await waitFor(cardText+'.includes("这些选择是否")');
  job=JSON.parse(await fs.readFile(path.join(profile,'skill-runs',jobEntries[0],'studio-job.json'),'utf8'));
  assert.equal(job.status,'waiting'); assert.equal(job.optionsSource,undefined);
  await evalUI('[...document.querySelectorAll(".wb-chat-messages button")].find(b=>b.innerText.includes("稍后回答")).click()');
  await evalUI('document.querySelector(".wb-chat-messages .coordinator-question-reopen").click()');
  await evalUI('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await fs.writeFile(path.join(output,'question-summary.png'),(await win.webContents.capturePage()).toPNG());
  await evalUI('[...document.querySelectorAll(".wb-chat-messages button")].find(b=>b.innerText.includes("确认这些选择")).click()');
  await services.runner.whenIdle(job.id);
  for(let i=0;i<100;i++){job=JSON.parse(await fs.readFile(path.join(profile,'skill-runs',jobEntries[0],'studio-job.json'),'utf8'));if(job.optionsSource)break;await delay(100);}
  assert.equal(job.settings.grade,'B');assert.equal(job.settings.generation_route,'model_api');assert.match(job.prompt,/保持蓝色产品，不增加额外文案/);
  if (process.argv.includes('--lifecycle')) {
    await evalUI(`(()=>{const menu=[...document.querySelectorAll('.lifecycle-menu')].find(menu=>menu.querySelector('summary')?.getAttribute('aria-label')?.includes('项目总管验收'));menu.open=true;[...menu.querySelectorAll('button')].find(button=>button.innerText.trim()==='归档').click()})()`);
    await waitFor('document.body.innerText.includes("项目已归档")');
    await waitFor('!document.querySelector("[data-project-session^=workbench]")');
    const status = await services.call('runs.get', { id: job.id });
    assert.equal(status.status, 'paused');
    await waitFor(`(async()=>{const {loadWorkspace}=await import('/src/storage.ts');const state=await loadWorkspace();return !!state.projects[0].archivedAt && state.projects[0].autoRunPaused})()`);
    await fs.writeFile(path.join(output,'lifecycle-report.json'), JSON.stringify({ok:true,checks:['archive succeeds without manually stopping','native coordinator paused','project session unmounted','archived data retained']},null,2));
  }

  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ok:true,checks:['permanent coordinator member', 'project-only role selection', 'custom skill retained in generic project', 'real runner reads product pixels and waits for options without generating', 'selected reviewer bound to run', 'persisted progress and no duplicate run after reload', 'inline step-by-step questions', 'back navigation and draft persistence', 'defer is not consent', 'exact choices and supplemental requirements reach real runner']},null,2));
  clearTimeout(timer); await server.close(); console.log('Project coordinator UI verified.'); app.exit(0);
}).catch(async error => { await fs.writeFile(path.join(output,'error.txt'),error.stack);if(win)await fs.writeFile(path.join(output,'failed.png'),(await win.webContents.capturePage()).toPNG()); console.error(error); clearTimeout(timer); await server?.close(); app.exit(1); });
