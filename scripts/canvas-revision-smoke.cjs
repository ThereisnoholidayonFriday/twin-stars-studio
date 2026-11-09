const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'canvas-revision-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const errors = [], checks = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 120; i++) { if (await evaluate(code)) return; await delay(100); }
  throw new Error('Timed out: ' + code);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(180);
}
async function button(label, scope = 'body') {
  const query = `Array.from(document.querySelector(${JSON.stringify(scope)}).querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  await waitFor(`!!(${query})`); await evaluate(`(${query}).click()`); await delay(180);
}
async function saved() {
  await evaluate(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function screenshot(name) {
  await delay(180);
  await fs.writeFile(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
const timeout = setTimeout(() => app.exit(1), 120000);
app.whenReady().then(async () => {
  console.log('smoke: app ready');
  await fs.mkdir(output, { recursive: true });
  const { createServer } = await import('vite');
  server = await createServer({ root, cacheDir: path.join(output, 'vite-cache'), server: { host: '127.0.0.1', port: 5219, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  console.log('smoke: server ready');
  win = new BrowserWindow({ width: 1600, height: 1000, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.on('console-message', event => { if (event.level === 'error' && !event.message.startsWith('ResizeObserver loop')) errors.push(event.message); });
  await win.loadURL(`http://127.0.0.1:${server.httpServer.address().port}/?qa=canvas-revision`);
  console.log('smoke: page loaded');
  await waitFor(`!!document.querySelector('.studio-shell')`);
  await evaluate(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts');
    const {normalizeProject}=await import('/src/projectCanvases.ts');
    const {saveWorkspace}=await import('/src/storage.ts');
    const s=initialState(),p=makeProject('画布验收项目','fine');p.id='canvas-qa';p.autoRunPaused=true;
    p.nodes=[
      {id:'prompt-qa',type:'studio',position:{x:20,y:280},data:{kind:'prompt',label:'文本',prompt:'产品横幅 1464×600，深色背景，清晰文案'}},
      {id:'generate-qa',type:'studio',position:{x:20,y:20},data:{kind:'generate',operation:'generate',label:'生成图片',prompt:'',modelId:'image-qa',sizeMode:'pixels',width:1464,height:600,resolution:'2K'}},
      {id:'result-qa',type:'studio',position:{x:460,y:50},data:{kind:'result',label:'验收图片',url:'/images/interior.jpg',width:1464,height:600,sourceNodeId:'generate-qa'}}];
    p.edges=[{id:'prompt-link',source:'prompt-qa',target:'generate-qa'},{id:'result-link',source:'generate-qa',target:'result-qa'}];
    p.viewport={x:20,y:20,zoom:.75};p.linkedFolders=[{id:'folder-a',name:'BRBCJ22',path:'D:/验收/BRBCJ22',scope:p.id,category:'product'}];
    p.participantModelIds=['text-qa','image-qa'];
    s.models=[{id:'text-qa',name:'推理模型',provider:'测试',modelId:'reasoning',baseUrl:'https://example.invalid',category:'reasoning',capabilities:['text','vision'],status:'unverified',concurrency:1},{id:'image-qa',name:'图片模型',provider:'测试',modelId:'image',baseUrl:'https://example.invalid',category:'image',capabilities:['image','edit'],status:'unverified',concurrency:1}];
    s.projects=[normalizeProject(p)];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=false;await saveWorkspace(s);
  })()`);
  await win.reload(); await waitFor(`!!document.querySelector('.canvas-assistant')`);
  console.log('smoke: seeded canvas loaded');
  await delay(400);
  const layout = await evaluate(`(()=>{const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}};return {library:rect('.sidebar'),chat:rect('.canvas-assistant'),canvas:rect('.canvas-flow-wrap')}})()`);
  assert(layout.library.right <= layout.chat.left + 1, JSON.stringify(layout));
  assert(layout.chat.right <= layout.canvas.left + 1, JSON.stringify(layout));
  assert(layout.canvas.width > 600, JSON.stringify(layout));
  assert(await evaluate(`!document.querySelector('.studio-picture .image-result-actions')`));
  await screenshot('canvas-three-columns');
  checks.push('项目库、画布对话、画布从左到右排列且互不遮挡；未选中图片没有操作栏');
  await click('[data-id="result-qa"] .image-result-preview');
  await waitFor(`!!document.querySelector('.studio-picture.is-selected .image-result-actions')`);
  await waitFor(`!!document.querySelector('.canvas-node-sidebar')`);
  assert(await evaluate(`(()=>{const s=getComputedStyle(document.querySelector('.studio-picture .image-result-actions'));return s.justifyContent==='flex-start'&&s.backgroundColor==='rgba(0, 0, 0, 0)'})()`));
  await screenshot('selected-image-actions');
  await button('图片反推', '.cns-tabs');
  await screenshot('image-reverse-sidebar');
  await click('[aria-label="返回画布"]');
  checks.push('选中图片的三个操作左对齐、透明底');
  await click('button[title="API 设置"]');
  await waitFor(`!!document.querySelector('.settings-model-card')`);
  const colors = await evaluate(`(()=>{const css=s=>{const c=getComputedStyle(document.querySelector(s));return {color:c.color,background:c.backgroundColor}};return {heading:css('.settings-page-heading h1'),card:css('.settings-model-card'),title:css('.settings-model-title h3'),nav:css('.settings-nav')}})()`);
  assert.equal(colors.card.background, 'rgb(35, 39, 48)');
  assert.equal(colors.heading.color, 'rgb(237, 241, 247)');
  assert.equal(colors.title.color, 'rgb(237, 241, 247)');
  await screenshot('canvas-api-settings');
  await button('添加推理模型');
  await waitFor(`!!document.querySelector('.api-setup')`);
  await screenshot('canvas-api-model-dialog');
  await click('.settings-modal button[aria-label="关闭弹窗"]');
  await click('[aria-label="返回上一页"]');
  await waitFor(`!!document.querySelector('.canvas-flow-wrap')`);
  checks.push('深色 API 设置与模型弹窗配色一致；返回按钮回到原画布');
  await evaluate(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['中文提示词：保持产品结构，输出 1464×600'],'设计提示词.txt',{type:'text/plain'}));document.querySelector('.canvas-workspace').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:1000,clientY:500}));})()`);
  await waitFor(`Array.from(document.querySelectorAll('.sn-heading strong')).some(n=>n.textContent.includes('设计提示词'))`);
  assert((await saved()).projects[0].nodes.some(n => n.data.prompt?.includes('中文提示词：保持产品结构')));
  checks.push('TXT 拖入创建文本节点并保存中文内容');
  await button('ChatStars', '.mode-switch');
  await waitFor(`!!document.querySelector('.wb-composer')`);
  await evaluate(`void(window.studioDesktop={folder:{choose:async()=>({ok:true,folder:{id:'folder-b',name:'品牌参考',path:'D:/验收/品牌参考',scope:'canvas-qa'}}),manage:async(id,input)=>({ok:true,state:'ready',total:19,failed:0}),tool:async()=>({ok:true,files:[]})}})`);
  await click('.wb-attachment-menu summary');
  await click('button[aria-label="选用项目素材"]');
  await waitFor(`!!document.querySelector('dialog.project-materials-dialog[open]')`);
  assert(await evaluate(`document.querySelector('.project-materials-dialog').textContent.includes('BRBCJ22')`));
  await button('关联文件夹', '.project-materials-dialog');
  await waitFor(`document.querySelectorAll('.project-materials-meta details p').length===2 && !document.querySelector('[aria-label="关闭项目素材"]').disabled`);
  await click('[aria-label="关闭项目素材"]');
  await click('.project-members .project-resources-button');
  await waitFor(`document.querySelectorAll('.resource-folder').length===2`);
  assert.equal((await saved()).projects[0].linkedFolders.length, 2);
  await screenshot('shared-folder-library');
  await button('解除关联', '.resource-folder');
  await waitFor(`document.querySelectorAll('.resource-folder').length===1`);
  await click('[aria-label="关闭项目资料"]');
  assert(await evaluate(`document.querySelector('.wb-link-folder').textContent.includes('1 个关联文件夹')`));
  assert.equal((await saved()).projects[0].linkedFolders.length, 1);
  checks.push('聊天与项目资料共用文件夹列表，新增及解除关联双向更新');
  await win.reload(); await waitFor(`!!document.querySelector('.wb-link-folder')`);
  assert.equal((await saved()).projects[0].linkedFolders.length, 1);
  checks.push('文件夹共享状态重启后保留');
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, colors, layout }, null, 2));
  console.log(JSON.stringify({ ok: true, checks }));
  clearTimeout(timeout); await server.close(); app.exit(0);
}).catch(async error => {
  console.error(error);
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: String(error), checks, errors }, null, 2));
  if (win) await screenshot('failure').catch(() => {});
  clearTimeout(timeout); await server?.close(); app.exit(1);
});
