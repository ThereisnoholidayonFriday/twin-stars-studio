const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const output=path.resolve('build-cache/chatstars-ui-smoke'),profile=path.join(output,'profile-'+Date.now());
app.setPath('userData',profile);
let win,server,failed=false; const calls=[],errors=[]; const delay=ms=>new Promise(r=>setTimeout(r,ms));
const run=source=>win.webContents.executeJavaScript(source);
async function wait(source){for(let i=0;i<200;i++){if(await run(`(()=>{try{return !!(${source})}catch{return false}})()`))return;await delay(100)}throw new Error('Timeout: '+source)}
async function shot(name){await delay(300);await fs.writeFile(path.join(output,name+'.png'),(await win.webContents.capturePage()).toPNG())}
const timer=setTimeout(()=>{console.error('Timeout');app.exit(1)},180000);
app.whenReady().then(async()=>{
 await fs.mkdir(output,{recursive:true});
 const product='data:image/png;base64,'+(await require('sharp')(path.resolve('public/images/chair.jpg')).resize(2048,1536,{fit:'cover'}).png().toBuffer()).toString('base64');
 const registry=require('../desktop/skill-registry.cjs').createSkillRegistry(profile);
 const sample=path.join(output,'SKILL.md');await fs.writeFile(sample,'---\nname: 简短文案\ndescription: 文案测试\n---\n用中文表达。');await registry.importPackage(sample);
 ipcMain.handle('qa:studio',async(_e,action,input)=>{try{let data;if(action==='skills.list')data=await registry.list();else if(action==='skills.categories')data=await registry.categories();else if(action==='skills.contentForRun')data=await registry.content(input);else if(action==='runs.list')data=[];else throw Error('QA blocked service '+action);return {ok:true,data}}catch(e){return {ok:false,error:e.message}}});
 const preload=path.join(output,'preload.cjs');await fs.writeFile(preload,`const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:studio',action,input),onEvent:()=>()=>{}},updates:{getState:async()=>({status:'unsupported',version:'qa',autoCheck:false}),onState:()=>()=>{}}});`);
 const {createServer}=await import('vite'),react=(await import('@vitejs/plugin-react')).default;
 server=await createServer({configFile:false,root:path.resolve('.'),plugins:[{name:'qa-api',configureServer(s){s.middlewares.use('/api/',(req,res)=>{let raw='';req.on('data',x=>raw+=x);req.on('end',()=>{res.setHeader('Content-Type','application/json');if(req.url.includes('studio/model')){const input=JSON.parse(raw);calls.push(input);res.end(JSON.stringify({data:{ok:true,images:input.action==='image'?[product]:[],text:input.action==='chat'?'模拟对话完成':'',elapsedMs:40,checkedAt:new Date().toISOString()}}))}else res.end(JSON.stringify({data:{},ok:true}))})})}},react()],optimizeDeps:{entries:['index.html']},server:{host:'127.0.0.1',port:5216,strictPort:true,watch:{ignored:['**/build-cache/**','**/release/**','**/resources/**']}}});await server.listen();
 win=new BrowserWindow({width:1500,height:1000,show:false,webPreferences:{preload,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
 win.webContents.on('console-message',(_e,level,message)=>{if(level>=2){errors.push(message);console.log('UI:',message)}});
 win.webContents.session.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith('http://127.0.0.1:5216')&&!details.url.startsWith('ws://127.0.0.1:5216')&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')&&!details.url.startsWith('devtools:')}));
 await win.loadURL('http://127.0.0.1:5216/');await wait('document.querySelectorAll("button").length>8');await delay(1000);
 await run(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts'),{normalizeProject,addCanvas}=await import('/src/projectCanvases.ts');const s=initialState();let p=normalizeProject({...makeProject('舒适家居','fine'),kind:'chat',mode:'workbench',platform:'',participantModelIds:['image','text'],nodes:[],edges:[],messages:[],assets:[]});p.assets=[{id:'reference',name:'椅子',url:${JSON.stringify(product)},width:600,height:450,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()}];p.messages=[{id:'image-message',role:'image',modelId:'image',action:'image',text:'模拟已生成图片',delivery:'complete',time:new Date().toISOString(),assetIds:['reference']}];p=addCanvas(p,'child','细节画布');p.activeCanvasId=p.canvases[0].id;p.nodes=[{id:'source',type:'studio',position:{x:0,y:50},data:{kind:'image',label:'椅子',assetId:'reference',url:p.assets[0].url,width:600,height:450}},{id:'generate',type:'studio',position:{x:600,y:70},data:{kind:'generate',operation:'generate',label:'图片生成',modelId:'image',prompt:'保留椅子，改成暖色背景',params:{},ratio:'4:3',resolution:'2K',count:1,sizeMode:'auto',outputSizeMode:'auto'}}];p.edges=[{id:'input',source:'source',target:'generate',type:'default'}];p.canvases[0]={...p.canvases[0],nodes:p.nodes,edges:p.edges};s.projects=[p];const base={provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',concurrency:1};s.models=[{...base,id:'image',name:'图片模型',modelId:'mock-image',category:'image',capabilities:['image','edit']},{...base,id:'text',name:'对话模型',modelId:'mock-text',category:'reasoning',capabilities:['text','vision']}];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.sidebarCollapsed=true;await saveWorkspace(s)})()`);
 await win.reload();await wait('document.querySelector(".image-result-card")');
 assert.deepEqual(await run('[...document.querySelectorAll(".wb-chat-gallery .image-result-actions button")].map(b=>b.title)'),['再次生成','引用','在画布打开']);
 assert.ok(await run('document.querySelector(".wb-chat-gallery img").getBoundingClientRect().width>350'));
 await shot('chatstars-images');
 await run('document.querySelector(".wb-chat-gallery [aria-label=引用]").click()');await wait('document.querySelector(".wb-composer .inline-image")');
 await run(`(()=>{const e=document.querySelector('.wb-composer .inline-input');e.focus();document.execCommand('insertText',false,' 保持结构');})()`);
 assert.match(await run('document.querySelector(".wb-composer .inline-input").innerText'),/保持结构/);
 await shot('inline-reference');
 // Suggestions produce atomic chips; native typing and undo keep the image reference.
 await run(`(()=>{const e=document.querySelector('.wb-composer .inline-input');e.focus();const r=document.createRange();r.selectNodeContents(e);r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r);document.execCommand('insertText',false,' $简短');})()`);
 await wait('document.querySelector(".skill-picker [role=option]")');
 await run('document.querySelector(".skill-picker [role=option]").click()');await wait('document.querySelector(".wb-composer .inline-skill")');
 await run(`(()=>{const e=document.querySelector('.wb-composer .inline-input');e.focus();document.execCommand('insertText',false,' @图片');})()`);
 await wait('document.querySelector(".wb-mention-menu [role=option]")');await run('document.querySelector(".wb-mention-menu [role=option]").click()');await wait('document.querySelector(".wb-composer .inline-member")');
 await shot('inline-tags');
 // Clipboard round-trip and undo/redo preserve atomic IDs, including Chinese input.
 const inlineBefore=await run('document.querySelector(".wb-composer .inline-input").value');
 await run(`(()=>{const e=document.querySelector('.wb-composer .inline-input');e.focus();const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);window.__clipboard=new DataTransfer();e.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:window.__clipboard}));})()`);
 await wait('document.querySelector(".wb-composer .inline-input").value === ""');
 await run(`document.querySelector('.wb-composer .inline-input').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:window.__clipboard}))`);
 assert.equal(await run('document.querySelector(".wb-composer .inline-input").value'),inlineBefore);
 await run(`document.querySelector('.wb-composer .inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))`);
 await wait('document.querySelector(".wb-composer .inline-input").value === ""');
 await run(`document.querySelector('.wb-composer .inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))`);
 assert.equal(await run('document.querySelector(".wb-composer .inline-input").value'),inlineBefore);
 await run(`(()=>{const e=document.querySelector('.wb-composer .inline-input');e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));document.execCommand('insertText',false,' 中文输入测试');e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}));e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中文输入测试'}));})()`);
 assert.match(await run('document.querySelector(".wb-composer .inline-input").innerText'),/中文输入测试/);
 assert.equal(calls.length,0,'IME confirmation does not send a request');

 await run('document.querySelector("[aria-label=选择项目成员]").click()');await wait('document.querySelector(".project-members-menu")');
 await run('document.querySelector(".wb-chat-messages").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await wait('!document.querySelector(".project-members-menu")');
 await delay(700);await win.reload();await wait('document.querySelector(".wb-composer .inline-skill")');assert.equal(await run('document.querySelectorAll(".wb-composer .inline-image").length'),1);
 await run('document.querySelector(".new-project-button").click()');await wait('document.querySelector(".new-project-modal")');
 assert.equal(await run('document.querySelectorAll(".new-task-options button").length'),3);assert.equal(await run('document.querySelector(".new-project-modal select").value'),'');await shot('create-project');await run('document.querySelector(".new-project-modal [title=关闭]").click()');

 await run('[...document.querySelectorAll(".mode-switch button")].find(b=>b.innerText.includes("无限画布")).click()');await wait('document.querySelector(".react-flow__node[data-id=generate]")');
 await delay(600);await shot('canvas-initial');
 assert.equal(await run('getComputedStyle(document.querySelector(".topbar")).backgroundColor'),'rgb(35, 39, 48)');
 const dock=await run('(()=>{const b=document.querySelector(".canvas-tools").getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})()');assert.ok(dock.y>800 && dock.w>dock.h,'bottom dock');
 await run(`document.querySelector('.react-flow__node[data-id=generate] .sn-heading button').click()`);await wait('document.querySelector(".cc-composer:not([hidden])")');
 assert.equal(await run('document.querySelectorAll(".react-flow__node[data-id=generate] .inline-input").length'),0);
 await run('document.querySelector(".cc-composer .cf-output-trigger").click()');await wait('document.querySelector(".cf-output-panel")');
 await run('document.querySelector(".react-flow__pane").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await wait('!document.querySelector(".cf-output-panel")');
 await shot('canvas-composer');

 await run('document.querySelector(".cc-composer .cc-submit").click()');await wait('document.querySelectorAll(".react-flow__node .image-result-card").length>=2');
 assert.equal(calls.filter(c=>c.action==='image').length,1);
 await wait('document.querySelectorAll(".react-flow__edge").length>=2');
 await shot('canvas-generated');
 await delay(700);await run(`(async()=>{window.__qaState=await (await import('/src/storage.ts')).loadWorkspace();return true})()`);
 const result=await run('(()=>{const p=window.__qaState.projects[0],out=p.nodes.find(n=>n.data.kind==="result");return {result:out?.id,edge:p.edges.find(e=>e.target===out?.id)}})()');assert.equal(result.edge.source,'generate');
 await run('document.querySelector(".canvas-view-picker").value="child";document.querySelector(".canvas-view-picker").dispatchEvent(new Event("change",{bubbles:true}))');await wait('document.querySelectorAll(".react-flow__node").length===0');
 await shot('child-canvas');
 // The detached canvas remains blank after restart; the default retains its output.
 await delay(700);await win.reload();await wait('document.querySelector(".canvas-view-picker")');assert.equal(await run('document.querySelector(".canvas-view-picker").value'),'child');
 assert.equal(await run('document.querySelectorAll(".react-flow__node").length'),0);
 await run(`(async()=>{const{loadWorkspace,saveWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace(),p=s.projects[0];p.activeCanvasId=p.canvases[0].id;p.nodes=Array.from({length:200},(_,i)=>({id:'perf-'+i,type:'studio',position:{x:(i%20)*460,y:Math.floor(i/20)*400},data:{kind:'image',label:'图片',url:'/images/chair.jpg',width:600,height:450}}));p.edges=[];p.viewport={x:60,y:60,zoom:0.35};p.canvases[0]={...p.canvases[0],nodes:p.nodes,edges:p.edges,viewport:p.viewport};await saveWorkspace(s);return true})()`);
 await win.reload();await wait('document.querySelectorAll(".react-flow__node").length>10');await delay(1200);
 await run(`window.__frames=[];window.__stopFrames=false;(()=>{let last=performance.now();function tick(now){window.__frames.push(now-last);last=now;if(!window.__stopFrames)requestAnimationFrame(tick)}requestAnimationFrame(tick)})()`);
 for(let i=0;i<40;i++){win.webContents.sendInputEvent({type:'mouseWheel',x:900,y:500,deltaX:0,deltaY:i<20?-18:18,canScroll:true});await delay(20)}
 win.webContents.sendInputEvent({type:'mouseDown',x:1150,y:800,button:'middle',clickCount:1});for(let i=0;i<35;i++){win.webContents.sendInputEvent({type:'mouseMove',x:1150-i*5,y:800-i*2,movementX:-5,movementY:-2});await delay(15)}win.webContents.sendInputEvent({type:'mouseUp',x:975,y:730,button:'middle',clickCount:1});
 await delay(200);const performanceReport=await run('(()=>{window.__stopFrames=true;const a=window.__frames.slice(3).sort((a,b)=>a-b);return {sceneNodes:200,visibleNodes:document.querySelectorAll(".react-flow__node").length,samples:a.length,p95ms:a[Math.floor(a.length*.95)],maxMs:a.at(-1)}})()');
 assert.ok(performanceReport.samples>15,'animation frames continue during navigation');await fs.writeFile(path.join(output,'performance.json'),JSON.stringify(performanceReport,null,2));await shot('canvas-performance');

 await fs.writeFile(path.join(output,'report.json'),JSON.stringify({passed:true,calls:calls.map(c=>({action:c.action,prompt:c.prompt})),errors,dock,result},null,2));
 console.log('CHATSTARS UI PASS',output);
}).catch(async e=>{console.error(e);if(win){await shot('failure').catch(()=>{});console.log((await run('document.body.innerText')).slice(-3000))}failed=true}).finally(async()=>{clearTimeout(timer);win?.destroy();await server?.close();app.exit(failed?1:0)});
