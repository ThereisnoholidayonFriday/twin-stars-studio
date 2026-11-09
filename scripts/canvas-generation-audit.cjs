/* Real Canvas UI integration audit. Only /api/studio/model is mocked; no provider calls. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'canvas-generation-audit');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const checks = [], errors = [], observations = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await evaluate(code)) return; await sleep(80); }
  throw new Error('Timed out: ' + code);
}
async function click(selector) {
  await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
  const point = await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),disabled:e.disabled}})()`);
  assert(!point.disabled, 'UI control disabled: ' + selector);
  win.webContents.focus();
  win.webContents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(100);
}
async function fill(selector, text) {
  await click(selector);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] });
  await win.webContents.insertText(text);
  await sleep(150);
}
async function saved() {
  await evaluate(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  return evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);
}
async function screenshot(name) {
  await fs.writeFile(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
async function installMock() {
  await evaluate(`(()=>{
    const originalFetch=window.fetch.bind(window);window.__auditRequests=[];window.__auditPending=[];
    window.fetch=(url,options={})=>{
      if(String(url)!=='/api/studio/model')return originalFetch(url,options);
      const request=JSON.parse(options.body);window.__auditRequests.push(request);
      return new Promise((resolve,reject)=>{
        const pending={request,aborted:false,respond:(value={})=>{
          if(pending.aborted)return;
          const {width=1600,height=900,error,duplicate=false}=value;
          const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
          const ctx=canvas.getContext('2d');ctx.fillStyle='hsl('+((duplicate?1:window.__auditRequests.length)*47)+' 55% 45%)';ctx.fillRect(0,0,width,height);
          const data=error?{ok:false,error,elapsedMs:2}:{ok:true,images:[canvas.toDataURL()],elapsedMs:2};
          resolve(new Response(JSON.stringify({data}),{status:200,headers:{'content-type':'application/json'}}));
        }};options.signal?.addEventListener('abort',()=>{pending.aborted=true;reject(new DOMException('Stopped by audit','AbortError'))},{once:true});window.__auditPending.push(pending);
      });
    };
  })()`);
}
async function seed(options = {}, previous) {
  await evaluate(`(async()=>{
    const {initialState,makeProject}=await import('/src/data.ts');
    const {normalizeProject}=await import('/src/projectCanvases.ts');
    const {saveWorkspace}=await import('/src/storage.ts');
    const options=${JSON.stringify(options)};
    let s=${previous ? JSON.stringify(previous) : 'initialState()'};
    let p=${previous ? 's.projects[0]' : "makeProject('生成链路验收','fine')"};
    if(!${!!previous}){
      const c=document.createElement('canvas');c.width=800;c.height=450;const ctx=c.getContext('2d');ctx.fillStyle='#317864';ctx.fillRect(0,0,800,450);const url=c.toDataURL();
      p.id='canvas-generation-audit';p.autoRunPaused=true;p.assets=[{id:'reference-asset',name:'产品参考',url,width:800,height:450,version:1,status:'draft',origin:'canvas',createdAt:new Date().toISOString()}];
      p.nodes=[
        {id:'text',type:'studio',position:{x:20,y:20},data:{kind:'prompt',label:'文本',prompt:'ORIGINAL_PROMPT 保持产品，背景纯蓝'}},
        {id:'reference',type:'studio',position:{x:20,y:340},data:{kind:'image',label:'产品参考',assetId:'reference-asset',url,width:800,height:450}},
        {id:'generate',type:'studio',position:{x:520,y:20},data:{kind:'generate',operation:'generate',label:'生成图片',prompt:'',modelId:'mock-a',outputSizeMode:'custom',width:1600,height:900,resolution:'original',count:1}}
      ];
      p.edges=[{id:'text-link',source:'text',sourceHandle:'out:text',target:'generate',targetHandle:'in:prompt'},{id:'reference-link',source:'reference',target:'generate',targetHandle:'in:reference'}];
      p.participantModelIds=['mock-a','mock-b'];
      s.models=['a','b'].map(id=>({id:'mock-'+id,name:'本地模拟模型 '+id,provider:'custom',protocol:'openai',baseUrl:'http://127.0.0.1:1/mock',modelId:'mock-image-'+id,category:'image',capabilities:['image','edit','mask'],status:'unverified',concurrency:1}));
    }
    if(options.producer) p.nodes=p.nodes.map(n=>n.id==='generate'?{...n,data:{...n.data,...options.producer}}:n);
    if(options.prompt) p.nodes=p.nodes.map(n=>n.id==='text'?{...n,data:{...n.data,prompt:options.prompt}}:n);
    if(options.multipleTargets){
      p.nodes=p.nodes.map(n=>n.id==='generate'?{...n,data:{...n.data,operation:'replicate',label:'一键复刻',prompt:'REPLICATE_PROMPT 保持产品身份',count:2}}:n);
      const reference=p.nodes.find(n=>n.id==='reference');
      p.nodes.push(...['a','b'].map((id,i)=>({id:'template-'+id,type:'studio',position:{x:20,y:650+i*330},data:{...reference.data,label:'模板 '+id,assetId:undefined}})));
      p.edges=[{id:'product-link',source:'reference',target:'generate',targetHandle:'in:product'},...['a','b'].map(id=>({id:'template-link-'+id,source:'template-'+id,target:'generate',targetHandle:'in:reference'}))];
    }
    if(options.textJoin){
      p.nodes.push({id:'text-2',type:'studio',position:{x:20,y:680},data:{kind:'prompt',label:'补充文本',prompt:'SECOND_TEXT 保持清晰轮廓'}},{id:'join',type:'studio',position:{x:20,y:950},data:{kind:'generate',label:'文本拼接',operation:'text-join',prompt:'JOIN_LOCAL 追加内容',params:{separator:'paragraph'}}});
      p.edges=p.edges.filter(e=>e.id!=='text-link');p.edges.push(...['text','text-2'].map(id=>({id:id+'-join',source:id,sourceHandle:'out:text',target:'join',targetHandle:'in:texts'})),{id:'join-generate',source:'join',sourceHandle:'out:text',target:'generate',targetHandle:'in:prompt'});
    }
    if(options.downstream){p.nodes.push({id:'downstream',type:'studio',position:{x:1000,y:20},data:{kind:'generate',operation:'generate',label:'下游生成',prompt:'DOWNSTREAM_PROMPT 背景红色',modelId:'mock-b',outputSizeMode:'custom',width:1600,height:900,resolution:'original'}});p.edges.push({id:'downstream-link',source:'generate',sourceHandle:'out:image',target:'downstream',targetHandle:'in:reference'});}
    p.nodes=p.nodes.map(n=>({...n,selected:false}));p.viewport={x:15,y:20,zoom:0.65};
    s.projects=[normalizeProject(p)];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=true;
    await saveWorkspace(s);
  })()`);
  win.reload();
  await waitFor(`!!document.querySelector('[data-id="generate"] .sn-heading')`);
  await installMock();
  const open = await evaluate(`document.querySelector('[aria-label="打开画布对话"]')?.getAttribute('aria-expanded')==='true'`);
  if (open) await click('[aria-label="打开画布对话"]');
  await sleep(200);
}
async function run() { await click('.canvas-run-workflow'); }
async function requestCount(count) { await waitFor(`window.__auditRequests.length===${count}`); }
async function respond(index, value = {}) { await evaluate(`window.__auditPending[${index}].respond(${JSON.stringify(value)})`); }
async function idle() { await waitFor(`!!document.querySelector('.canvas-run-workflow')`); }
async function requests() { return evaluate(`window.__auditRequests.map(r=>({model:r.config.id,prompt:r.prompt,size:r.size,imageResolution:r.imageResolution,aspectRatio:r.aspectRatio,references:r.images?.length||0}))`); }
function project(state) { return state.projects[0]; }
function results(state) { return project(state).nodes.filter(n => n.data.kind === 'result'); }
const watchdog = setTimeout(() => { console.error('audit watchdog'); app.exit(1); }, 240000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const { createServer } = await import('vite');
  server = await createServer({ root, cacheDir: path.join(output, 'vite-cache'), server: { host: '127.0.0.1', port: 5241, strictPort: true, hmr: false, watch: null } });
  await server.listen();
  win = new BrowserWindow({ width: 1760, height: 1100, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => { callback({ cancel: /^https?:/.test(details.url) && !details.url.startsWith('http://127.0.0.1:5241/') }); });
  win.webContents.on('console-message', event => { if (event.level === 'error' && !event.message.startsWith('ResizeObserver loop')) errors.push(event.message); });
  await win.loadURL('http://127.0.0.1:5241/?qa=canvas-generation-audit');
  await waitFor(`!!document.querySelector('.studio-shell')`);
  await seed();
  await run(); await requestCount(1);
  const firstRequest = (await requests())[0];
  assert(firstRequest.prompt.includes('ORIGINAL_PROMPT'), 'Connected text was not sent');
  assert.equal(firstRequest.references, 1);assert.equal(firstRequest.model, 'mock-a');assert.equal(firstRequest.size, '1600x900');
  await waitFor(`document.querySelectorAll('.react-flow__node-generationProgress').length===1`);
  assert(await evaluate(`Array.from(document.querySelectorAll('.react-flow__edge')).some(e=>e.dataset.id?.startsWith('edge-progress-'))`), 'Progress card lacks rendered source edge');
  await screenshot('01-connected-generation-progress');
  await respond(0);await idle();
  const first = await saved();const firstResult = results(first)[0];
  assert(firstResult && !firstResult.data.stale, JSON.stringify(firstResult?.data));
  assert.equal(firstResult.data.width,1600);assert.equal(firstResult.data.height,900);
  assert(project(first).edges.some(e=>e.source==='generate'&&e.target===firstResult.id));
  assert(firstResult.data.generationPrompt.includes('ORIGINAL_PROMPT'));assert.equal(firstResult.data.generationSettings.modelId,'mock-a');
  assert.equal(await evaluate(`document.querySelectorAll('.react-flow__node-generationProgress').length`),0);
  checks.push('Connected text and reference run from empty local prompt; visible progress edge; decoded actual pixels, saved result edge and snapshots');
  console.log('audit: normal generation passed');

  await seed({producer:{modelId:'mock-b',width:512,height:512,prompt:'CHANGED_LOCAL_PROMPT'},prompt:'CHANGED_UPSTREAM_PROMPT'},first);
  await click(`[data-id="${firstResult.id}"] .image-result-preview`);
  await click(`[data-id="${firstResult.id}"] [aria-label="再次生成"]`);
  await requestCount(1);const replayRequest=(await requests())[0];
  assert.equal(replayRequest.model,'mock-a');assert.equal(replayRequest.size,'1600x900');assert.equal(replayRequest.references,1);
  assert(replayRequest.prompt.includes('ORIGINAL_PROMPT'));assert(!replayRequest.prompt.includes('CHANGED_UPSTREAM_PROMPT'));assert(!replayRequest.prompt.includes('CHANGED_LOCAL_PROMPT'));
  await respond(0);await idle();const replayed=await saved();assert.equal(results(replayed).length,2);assert.equal(results(replayed).at(-1).data.stale,false);
  checks.push('Real 再次生成 button replays original prompt, model, references, and actual dimensions after producer/upstream changes');
  console.log('audit: replay passed');

  await seed();await run();await requestCount(1);
  await fill('[data-id="text"] [role="textbox"]','EDITED_DURING_RUN 背景改绿色');
  assert(project(await saved()).nodes.find(n=>n.id==='text').data.prompt.includes('EDITED_DURING_RUN'));
  await respond(0);await idle();const changed=await saved();assert.equal(results(changed)[0].data.stale,true);assert.equal(project(changed).nodes.find(n=>n.id==='generate').data.executionFailed,true);
  checks.push('Real keyboard edit during request marks returned image historical and blocks workflow success');
  console.log('audit: stale input passed');

  await seed({downstream:true});await run();await requestCount(1);await respond(0,{error:'MOCK_PROVIDER_FAILURE'});await idle();
  const failed=await saved();assert.equal(results(failed).length,0);assert.equal((await requests()).length,1);assert(project(failed).nodes.find(n=>n.id==='generate').data.executionMessage.includes('MOCK_PROVIDER_FAILURE'));
  assert.equal(await evaluate(`document.querySelectorAll('.react-flow__node-generationProgress').length`),0);
  await run();await requestCount(2);await respond(1);await requestCount(3);
  const retryRequests=await requests();assert.equal(retryRequests[2].model,'mock-b');assert.equal(retryRequests[2].references,1);assert(retryRequests[2].prompt.includes('DOWNSTREAM_PROMPT'));
  await respond(2);await idle();const retried=await saved();assert.equal(results(retried).filter(n=>!n.data.stale).length,2);
  checks.push('Provider failure stops downstream and clears progress; explicit workflow retry runs producer before consumer with its real result');
  console.log('audit: workflow error and retry passed');

  await seed({producer:{count:2},downstream:true});await run();await requestCount(1);await respond(0);await requestCount(2);
  const stopSelector='.canvas-execution-controls button';
  const stopIndex=await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(stopSelector)})).findIndex(b=>b.textContent.trim()==='停止')`);
  assert(stopIndex>=0);await click(`.canvas-execution-controls button:nth-of-type(${stopIndex+1})`);await idle();
  const stopped=await saved();assert.equal((await requests()).length,2);assert.equal(results(stopped).length,1);assert.equal(results(stopped)[0].data.stale,true);
  assert.equal(await evaluate('window.__auditPending[1].aborted'),true);assert.equal(await evaluate(`document.querySelectorAll('.react-flow__node-generationProgress').length`),0);
  checks.push('Stop aborts pending batch request, retains completed image as incomplete, and does not run downstream');
  console.log('audit: cancellation passed');

  await seed({producer:{count:2}});await run();await requestCount(1);
  assert.equal(await evaluate(`document.querySelectorAll('.react-flow__node-generationProgress').length`),2);
  await respond(0);await requestCount(2);await respond(1);await idle();
  const batch=await saved();assert.equal(results(batch).length,2);assert(results(batch).every(n=>!n.data.stale));assert.equal(new Set(results(batch).map(n=>n.data.outputBatchId)).size,1);
  checks.push('Two-image batch renders two progress cards and stores one complete output batch');
  console.log('audit: complete batch passed');

  await seed();await run();await requestCount(1);await respond(0,{width:1200,height:600});await idle();
  const mismatch=await saved();const mismatched=results(mismatch)[0];
  assert.equal(mismatched.data.width,1200);assert.equal(mismatched.data.height,600);assert(mismatched.data.stale);assert(mismatched.data.outputWarning.includes('尺寸不符'));
  await click(`[data-id="${mismatched.id}"] .image-result-preview`);await click(`[data-id="${mismatched.id}"] [aria-label="再次生成"]`);await requestCount(2);
  assert.equal((await requests())[1].size,'1200x600');await respond(1,{width:1200,height:600});await idle();assert.equal(results(await saved()).at(-1).data.stale,false);
  checks.push('Unexpected provider dimensions are retained and reported; regeneration uses decoded pixels rather than the original request and can recover');
  console.log('audit: size mismatch recovery passed');

  await seed({textJoin:true});await run();await requestCount(1);
  const joinedRequest=(await requests())[0];assert(joinedRequest.prompt.includes('ORIGINAL_PROMPT'));assert(joinedRequest.prompt.includes('SECOND_TEXT'));assert(joinedRequest.prompt.includes('JOIN_LOCAL'));
  await respond(0);await idle();const joined=await saved();assert(project(joined).nodes.some(n=>n.data.kind==='prompt'&&n.data.label==='拼接结果'));assert.equal(results(joined).length,1);assert.equal(results(joined)[0].data.stale,false);
  checks.push('Local text-join executes before its image consumer, preserving both connected texts and appended local text without a text-model request');
  console.log('audit: local utility chain passed');

  await seed({multipleTargets:true});await run();await requestCount(1);
  const totalProgress=await evaluate(`document.querySelectorAll('.react-flow__node-generationProgress').length`);
  assert.equal(totalProgress,4,'Two templates × two images need four progress cards');
  for(let index=0;index<4;index++){
    await requestCount(index+1);
    const stage=await evaluate(`import('/src/generationProgress.ts').then(m=>m.getGenerationProgress('canvas:canvas-generation-audit:generate:${index}')?.stage)`);
    assert.equal(stage,'generating','Each batch target must advance its own progress card');
    await respond(index);
  }
  await idle();const targets=await saved();assert.equal(results(targets).length,4);assert(results(targets).every(n=>!n.data.stale));assert.equal(new Set(results(targets).map(n=>n.data.outputBatchId)).size,1);
  checks.push('Two templates × two outputs produce four distinct progress states and four successful same-batch results');
  console.log('audit: multiple target batch passed');
  observations.push({firstRequest,replayRequest,retryRequests});
  await screenshot('02-complete-batch');
  assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks,observations,errors},null,2));
  console.log(JSON.stringify({ok:true,checks}));clearTimeout(watchdog);await server.close();app.exit(0);
}).catch(async error=>{
  console.error(error);await fs.mkdir(output,{recursive:true});
  if(win){await screenshot('failure').catch(()=>{});observations.push({requests:await requests().catch(()=>[]),body:await evaluate(`document.body.innerText`).catch(()=>''),state:await saved().then(s=>({nodes:project(s).nodes.map(n=>({id:n.id,kind:n.data.kind,label:n.data.label,prompt:n.data.prompt,stale:n.data.stale,message:n.data.executionMessage})),edges:project(s).edges})).catch(()=>null)});}
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:false,error:String(error),checks,errors,observations},null,2));clearTimeout(watchdog);await server?.close();app.exit(1);
});
