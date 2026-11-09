/* Hidden real-input Canvas audit for delayed imports and asynchronous commits during drag. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'canvas-async-boundaries-smoke');
const baseline = process.argv.includes('--baseline'), phase = baseline ? 'before' : 'after';
const report = { phase, checks: [], observations: [], errors: [] };
app.setPath('userData', path.join(output, 'profile-' + phase + '-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 200; i++) { if (await evaluate(code)) return; await sleep(60); }
  throw new Error('Timed out: ' + code);
}
function check(ok, description, details) {
  report.checks.push({ description, passed: !!ok, ...(details ? { details } : {}) });
  if (!baseline) assert(ok, description + (details ? ': ' + JSON.stringify(details) : ''));
}
async function clickExpression(expression, button = 'left') {
  await waitFor(`!!(${expression})`);
  const p = await evaluate(`(()=>{const r=(${expression}).getBoundingClientRect();return{x:Math.round(r.x+r.width*.4),y:Math.round(r.y+r.height*.4)}})()`);
  win.webContents.focus();
  win.webContents.sendInputEvent({ type: 'mouseMove', ...p });
  win.webContents.sendInputEvent({ type: 'mouseDown', ...p, button, clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', ...p, button, clickCount: 1 });
  await sleep(100);
}
const click = (selector, button) => clickExpression(`document.querySelector(${JSON.stringify(selector)})`, button);
async function fill(selector, text) {
  await click(selector);
  for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'A', modifiers: ['control'] });
  await win.webContents.insertText(text);await sleep(100);
}
async function state() {
  await evaluate(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace()).then(s=>{const p=s.projects[0];return {nodes:p.nodes.map(n=>({...n,data:{...n.data,url:n.data.url?'[image]':undefined,selectionMask:undefined}})),edges:p.edges,assets:p.assets.map(a=>({id:a.id,name:a.name})),canvases:p.canvases.map(c=>({id:c.id,nodes:c.nodes.map(n=>({id:n.id,position:n.position,data:{kind:n.data.kind,label:n.data.label,prompt:n.data.prompt}}))}))}})`);
}
async function selectCanvas(id) {
  await evaluate(`(()=>{const el=document.querySelector('[aria-label="切换画布"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,${JSON.stringify(id)});el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('[aria-label="切换画布"]').value===${JSON.stringify(id)}`);
  await waitFor(`!!document.querySelector('[data-id="${id === 'secondary' ? 'other-text' : 'text'}"]')`);
  await sleep(120);
}
async function seed() {
  await evaluate(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts');const {normalizeProject}=await import('/src/projectCanvases.ts');const {saveWorkspace}=await import('/src/storage.ts');
    const s=initialState(),p=makeProject('异步边界验收','fine');p.id='async-boundaries';p.autoRunPaused=true;
    const c=document.createElement('canvas');c.width=800;c.height=450;const ctx=c.getContext('2d');ctx.fillStyle='#388575';ctx.fillRect(0,0,c.width,c.height);const url=c.toDataURL();
    p.assets=[{id:'ref-asset',name:'原始参考图',url,width:800,height:450,status:'source',version:1,origin:'canvas',createdAt:new Date().toISOString()}];
    p.nodes=[
      {id:'text',type:'studio',position:{x:20,y:20},data:{kind:'prompt',label:'文本',prompt:'ORIGINAL_PROMPT 保留产品'}},
      {id:'reference',type:'studio',position:{x:20,y:330},data:{kind:'image',label:'原始参考图',assetId:'ref-asset',url,width:800,height:450}},
      {id:'generate',type:'studio',position:{x:500,y:20},data:{kind:'generate',label:'生成图片',operation:'generate',prompt:'',modelId:'mock-image',outputSizeMode:'custom',width:800,height:450,resolution:'original',count:1}},
      {id:'target',type:'studio',position:{x:500,y:360},data:{kind:'image',label:'待导入图片',width:800,height:450}}
    ];
    p.edges=[{id:'prompt-edge',source:'text',sourceHandle:'out:text',target:'generate',targetHandle:'in:prompt'},{id:'reference-edge',source:'reference',target:'generate',targetHandle:'in:reference'}];
    p.viewport={x:20,y:20,zoom:.75};p.participantModelIds=['mock-image'];
    const normalized=normalizeProject(p);normalized.canvases.push({id:'secondary',name:'另一画布',nodes:[{id:'other-text',type:'studio',position:{x:20,y:20},data:{kind:'prompt',label:'另一画布文本',prompt:'OTHER_CANVAS'}}],edges:[],viewport:{x:20,y:20,zoom:.75}});
    s.projects=[normalized];s.models=[{id:'mock-image',name:'本地模拟图片',provider:'custom',protocol:'openai',baseUrl:'http://127.0.0.1:1/mock',modelId:'mock-image',category:'image',capabilities:['image','edit'],status:'unverified',concurrency:1}];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=true;await saveWorkspace(s);
  })()`);
  win.reload();await waitFor(`!!document.querySelector('[data-id="reference"] img')`);
  if (await evaluate(`document.querySelector('[aria-label="打开画布对话"]')?.getAttribute('aria-expanded')==='true'`)) await click('[aria-label="打开画布对话"]');
  await evaluate(`(()=>{
    const originalRead=FileReader.prototype.readAsDataURL,originalBuffer=File.prototype.arrayBuffer,originalFetch=window.fetch.bind(window);
    window.__delayedReads=[];window.__delayedModel=[];
    FileReader.prototype.readAsDataURL=function(file){if(file.name?.startsWith('DELAY_')){window.__delayedReads.push(()=>originalRead.call(this,file));return;}return originalRead.call(this,file)};
    File.prototype.arrayBuffer=function(){if(this.name.startsWith('DELAY_'))return new Promise((resolve,reject)=>window.__delayedReads.push(()=>originalBuffer.call(this).then(resolve,reject)));return originalBuffer.call(this)};
    window.fetch=(url,options={})=>String(url)==='/api/studio/model'?new Promise((resolve,reject)=>{window.__delayedModel.push(()=>{const c=document.createElement('canvas');c.width=800;c.height=450;const ctx=c.getContext('2d');ctx.fillStyle='#e88044';ctx.fillRect(0,0,800,450);resolve(new Response(JSON.stringify({data:{ok:true,images:[c.toDataURL()],elapsedMs:1}}),{headers:{'content-type':'application/json'}}))});options.signal?.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true})}):originalFetch(url,options);
  })()`);
  await sleep(150);
}
async function delayedImport(kind, target) {
  await evaluate(`(async()=>{
    const dt=new DataTransfer();
    ${kind === 'text' ? "dt.items.add(new File(['DELAYED_TEXT_CONTENT 中文导入'],'DELAY_prompt.txt',{type:'text/plain'}));" : "const c=document.createElement('canvas');c.width=800;c.height=450;c.getContext('2d').fillRect(0,0,800,450);const blob=await new Promise(r=>c.toBlob(r));dt.items.add(new File([blob],'DELAY_image.png',{type:'image/png'}));"}
    ${target ? "const input=document.querySelector('[data-id=\"target\"] input[type=\"file\"]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));" : "document.querySelector('.canvas-workspace').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:1200,clientY:700}));"}
  })()`);
  await waitFor('window.__delayedReads.length===1');
}
async function releaseImport() { await evaluate('window.__delayedReads.shift()()');await sleep(650); }
async function beginDrag() {
  const before=await state();
  const p=await evaluate(`(()=>{const r=document.querySelector('[data-id="reference"] .image-result-preview img').getBoundingClientRect();return{x:Math.round(r.x+r.width*.35),y:Math.round(r.y+r.height*.4)}})()`);
  const dx=120,dy=45;
  win.webContents.focus();win.webContents.sendInputEvent({type:'mouseMove',...p});win.webContents.sendInputEvent({type:'mouseDown',...p,button:'left',clickCount:1});
  for(let i=1;i<=10;i++){win.webContents.sendInputEvent({type:'mouseMove',x:p.x+dx*i/10,y:Math.round(p.y+dy*i/10),button:'left',buttons:1});await sleep(20);}
  await waitFor(`document.querySelector('[data-id="reference"]').classList.contains('dragging')`);
  const position=before.nodes.find(n=>n.id==='reference').position;
  const expected=await evaluate(`(()=>{const matrix=new DOMMatrix(getComputedStyle(document.querySelector('[data-id="reference"]')).transform);return{x:matrix.m41,y:matrix.m42}})()`);
  // React Flow applies its pointer activation threshold before starting motion.
  // Compare persistence with the actual rendered live position, not raw pointer distance.
  assert(expected.x-position.x>120&&expected.y-position.y>40,'Native drag must visibly move the image');
  return {before:position,end:{x:p.x+dx,y:p.y+dy},expected};
}
async function endDrag(drag) {
  win.webContents.sendInputEvent({type:'mouseUp',...drag.end,button:'left',clickCount:1});await sleep(200);
}
const watchdog=setTimeout(()=>{console.error('Async boundaries audit timed out');app.exit(1)},180000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});const {createServer}=await import('vite');server=await createServer({root,cacheDir:path.join(output,'vite-cache-'+phase),server:{host:'127.0.0.1',port:5245,strictPort:true,hmr:false,watch:null}});await server.listen();
  win=new BrowserWindow({width:1760,height:1100,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:/^https?:/.test(details.url)&&!details.url.startsWith('http://127.0.0.1:5245/')}));
  win.webContents.on('console-message',e=>{if(e.level==='error'&&!e.message.startsWith('ResizeObserver loop'))report.errors.push(e.message)});
  await win.loadURL('http://127.0.0.1:5245/?qa=canvas-async-boundaries');await waitFor(`!!document.querySelector('.studio-shell')`);

  await seed();await delayedImport('image',true);await selectCanvas('secondary');await selectCanvas('async-boundaries-canvas');
  await fill('[data-id="text"] [role="textbox"]','EDIT_AFTER_RETURN_TARGET');
  await click('[data-id="target"]','right');
  await clickExpression(`Array.from(document.querySelectorAll('[aria-label="节点操作"] button')).find(b=>b.textContent.includes('删除'))`);
  await waitFor(`!document.querySelector('[data-id="target"]')`);
  await releaseImport();const targetState=await state();
  report.observations.push({name:'delayed-target-import-after-session-return',state:targetState});
  check(!targetState.nodes.some(n=>n.id==='target'),'A1: Delayed import cannot revive a target deleted after returning to its canvas');
  check(targetState.nodes.find(n=>n.id==='text').data.prompt==='EDIT_AFTER_RETURN_TARGET','A1: Delayed target import preserves newer text edits');
  console.log('async audit: target session boundary checked');

  await seed();await delayedImport('text',false);await selectCanvas('secondary');await selectCanvas('async-boundaries-canvas');
  await fill('[data-id="text"] [role="textbox"]','EDIT_AFTER_RETURN_TEXT');await click('button[title="添加提示词"]');
  const beforeText=await state(),addedId=beforeText.nodes.find(n=>!['text','reference','generate','target'].includes(n.id))?.id;assert(addedId,'New text node was not created');
  await releaseImport();const textState=await state();report.observations.push({name:'delayed-text-import-after-session-return',state:textState});
  check(textState.nodes.some(n=>n.id===addedId),'A2: Delayed TXT import preserves a node created after session return');
  check(textState.nodes.find(n=>n.id==='text').data.prompt==='EDIT_AFTER_RETURN_TEXT','A2: Delayed TXT import preserves newer prompt edits');
  check(!textState.canvases.find(c=>c.id==='secondary').nodes.some(n=>n.data.prompt?.includes('DELAYED_TEXT_CONTENT')),'A2: Import never leaks into the other canvas');
  console.log('async audit: TXT session boundary checked');

  await seed();await click('.canvas-run-workflow');await waitFor('window.__delayedModel.length===1');const modelDrag=await beginDrag();
  await evaluate('window.__delayedModel.shift()()');await waitFor(`!!document.querySelector('.canvas-run-workflow')`);await sleep(120);
  const duringModel=await state();await endDrag(modelDrag);const afterModel=await state();
  report.observations.push({name:'generation-completes-during-native-drag',before:modelDrag.before,during:duringModel,after:afterModel});
  check(duringModel.nodes.filter(n=>n.data.kind==='result').length===1,'B1: Explicit save while dragging includes the newly generated result');
  check(afterModel.nodes.filter(n=>n.data.kind==='result').length===1,'B1: Mouse release retains the newly generated result');
  const modelPosition=afterModel.nodes.find(n=>n.id==='reference').position;
  check(Math.abs(modelPosition.x-modelDrag.expected.x)<2&&Math.abs(modelPosition.y-modelDrag.expected.y)<2,'B1: Saved coordinates retain the real pointer drag',modelPosition);
  console.log('async audit: generation during drag checked');

  await seed();await delayedImport('image',false);const importDrag=await beginDrag();await releaseImport();
  const duringImport=await state();await endDrag(importDrag);const afterImport=await state();
  report.observations.push({name:'import-completes-during-native-drag',before:importDrag.before,during:duringImport,after:afterImport});
  check(duringImport.nodes.some(n=>n.data.label==='DELAY_image.png'),'B2: Explicit save while dragging includes the newly imported node');
  check(afterImport.nodes.some(n=>n.data.label==='DELAY_image.png'),'B2: Mouse release retains the newly imported node');
  const importPosition=afterImport.nodes.find(n=>n.id==='reference').position;
  check(Math.abs(importPosition.x-importDrag.expected.x)<2&&Math.abs(importPosition.y-importDrag.expected.y)<2,'B2: Import completion preserves dragged coordinates',importPosition);
  console.log('async audit: import during drag checked');

  await fs.writeFile(path.join(output,phase+'.png'),(await win.webContents.capturePage()).toPNG());
  assert.deepEqual(report.errors,[]);if(baseline)assert(report.checks.some(c=>!c.passed),'Baseline did not reproduce a regression');report.ok=true;
}).catch(error=>{report.ok=false;report.error=error.stack;console.error(error)}).finally(async()=>{
  clearTimeout(watchdog);await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,phase+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,phase,checks:report.checks}));win?.destroy();await server?.close();app.exit(report.ok?0:1);
});
