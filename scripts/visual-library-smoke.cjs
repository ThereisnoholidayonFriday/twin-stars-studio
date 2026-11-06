const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),output=path.join(root,'build-cache','visual-library-smoke'),port=5232;
app.setPath('userData',path.join(output,'profile-'+Date.now()));app.disableHardwareAcceleration();
let win,server,failed=false;const errors=[],calls=[],delay=ms=>new Promise(r=>setTimeout(r,ms));
const run=code=>win.webContents.executeJavaScript(code);
async function wait(code){for(let i=0;i<180;i++){if(await run('(()=>{try{return !!('+code+')}catch{return false}})()'))return;await delay(150)}throw Error('Timeout: '+code)}
async function clickText(text,scope='document'){const q='[...'+scope+'.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(text)+')';await wait(q);await run(q+'.click()');await delay(150)}
async function shot(name){await delay(300);await fs.writeFile(path.join(output,name+'.png'),(await win.webContents.capturePage()).toPNG())}
async function input(selector,value){await run('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}))})()')}
const timeout=setTimeout(()=>{console.error('visual library timeout');app.exit(1)},240000);
app.whenReady().then(async()=>{
 await fs.mkdir(output,{recursive:true});
 const product='data:image/png;base64,'+(await require('sharp')({create:{width:300,height:400,channels:4,background:'#ae8975'}}).png().toBuffer()).toString('base64');
 ipcMain.handle('visual:service',async(_event,action)=>({ok:true,data:action.endsWith('list')?[]:{}}));
 const preload=path.join(output,'preload.cjs');
 await fs.writeFile(preload,'const {contextBridge,ipcRenderer}=require("electron");contextBridge.exposeInMainWorld("studioDesktop",{services:{call:(a,i)=>ipcRenderer.invoke("visual:service",a,i),onEvent:()=>()=>{}},updates:{getState:async()=>({status:"unsupported",version:"qa",autoCheck:false}),onState:()=>()=>{}}});');
 const {createServer}=await import('vite'),react=(await import('@vitejs/plugin-react')).default;
 server=await createServer({configFile:false,root,cacheDir:path.join(output,"vite-cache"),plugins:[{name:'visual-api',configureServer(s){s.middlewares.use('/api/',(req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{res.setHeader('Content-Type','application/json');if(req.url.includes('studio/model')){const request=JSON.parse(raw);calls.push(request);res.end(JSON.stringify({data:{ok:true,text:JSON.stringify({layout:'QA 品牌手册：标题 32 pt；四边留白 24 px。',colors:'QA 品牌手册：主色 #163A6B，背景 #FFFFFF。'}),elapsedMs:20}}))}else res.end(JSON.stringify({data:[],ok:true}))})})}},react()],optimizeDeps:{entries:['index.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/build-cache/**','**/release/**','**/resources/**']}}});await server.listen();
 win=new BrowserWindow({width:1500,height:1000,show:false,webPreferences:{preload,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
 win.webContents.on('console-message',(_e,level,message)=>{if(level>=3){errors.push(message);console.log('UI:',message)}});
 win.webContents.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('http://127.0.0.1:'+port)&&!d.url.startsWith('ws://127.0.0.1:'+port)&&!d.url.startsWith('data:')&&!d.url.startsWith('blob:')&&!d.url.startsWith('devtools:')}));
 await win.loadURL('http://127.0.0.1:'+port);await wait('document.querySelector(".sidebar")');await delay(800);
 await run(`(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts'),{normalizeProject}=await import('/src/projectCanvases.ts');const s=initialState();let p=normalizeProject({...makeProject('视觉升级验收','fine'),kind:'chat',mode:'workbench',nodes:[],edges:[],messages:[],assets:[],participantModelIds:['text','image']});p.assets=Array.from({length:4},(_,i)=>({id:'p'+i,name:'项目图片'+(i+1),url:${JSON.stringify(product)},width:300,height:400,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()}));s.projects=[p];s.sharedAssets=Array.from({length:3},(_,i)=>({...p.assets[0],id:'s'+i,name:'image-'+i+'.png',folderId:'red',categoryId:'product',tags:['柔软','产品']}));s.assetCategories=[{id:'product',name:'理疗产品'}];s.assetFolders=[{id:'red',name:'红光垫',categoryId:'product'}];s.brands=[];s.models=[{id:'text',name:'QA 文字模型',modelId:'mock-text',provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',capabilities:['text'],category:'reasoning'},{id:'image',name:'QA 图片模型',modelId:'mock-image',provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',capabilities:['image','edit'],category:'image'}];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.sidebarCollapsed=true;await saveWorkspace(s)})()`);
 await win.reload();await wait('document.querySelector(".wb-project-gallery-toggle")');
 await run('(()=>{const b=document.querySelector(".wb-project-gallery-toggle");if(b.getAttribute("aria-expanded")==="false")b.click()})()');
 await wait('document.querySelectorAll(".wb-project-gallery article").length===4');
 const gallery=await run('(()=>{const a=[...document.querySelectorAll(".wb-project-gallery article")].map(e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height}});return a})()');
 assert.ok(gallery[0].width<=265&&gallery[0].height<350,'compact cards');
 assert.equal(gallery[0].y,gallery[3].y,'four images horizontal');await shot('chat-project-images');
 await clickText('关联资产文件夹');await wait('document.querySelector(".asset-folder-picker[open]")');await clickText('关联并调用','document.querySelector(".asset-folder-picker")');await wait('document.querySelectorAll(".wb-composer .inline-image").length===3');
 await shot('chat-folder-references');
 await run('document.querySelector("[aria-label=展开项目侧栏]").click()');
 await run('[...document.querySelector(".sidebar").querySelectorAll("button")].find(b=>b.textContent.includes("素材库")).click()');
 await clickText('资产库','document.querySelector(".sidebar")');await wait('document.querySelectorAll(".asset-library-card").length===3');
 for(const q of ['红光','柔软','理疗']){await input('[aria-label=搜索资产]',q);await delay(250);assert.equal(await run('document.querySelectorAll(".asset-library-card").length'),3)}
 await shot('asset-library-search');
 await input('[aria-label=搜索资产]','');
 const order=await run('document.querySelector(".asset-organization").innerText');assert.ok(order.indexOf('分类')<order.indexOf('文件夹')&&order.indexOf('文件夹')<order.indexOf('标签'));
 await run('document.querySelector(".asset-select-all input").click()');await wait('document.querySelector(".asset-library-batch-bar").innerText.includes("导出所选（3）")');await shot('asset-library-batch');
 await clickText('品牌规范','document.querySelector(".sidebar")');await wait('document.querySelector(".bl-page")');await clickText('新建品牌','document.querySelector(".bl-library-toolbar")');await wait('document.querySelector(".bl-editor")');
 await input('.bl-basics input','LOOM');
 assert.equal(await run('document.querySelector(".bl-page").innerText.includes("主要图内语种")'),false);
 assert.equal(await run('document.querySelectorAll(".bl-upload-grid input[type=file]:not([webkitdirectory])").length'),2);
 await run(`(()=>{const f=new File(['品牌手册：标题 32 pt，四边留白 24 px。主色 #163A6B，背景 #FFFFFF。'],'QA品牌手册.txt',{type:'text/plain'}),d=new DataTransfer();d.items.add(f);const input=document.querySelector('.bl-editor .local-files input[type=file]')||document.querySelector('.bl-editor input[type=file]');input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
 await wait('document.querySelector(".bl-editor").innerText.includes("QA品牌手册.txt")');await clickText('读取并总结规范');await wait('document.querySelector(".bl-summary-preview")');await clickText('采用结论');
 await wait('document.querySelector(".bl-guidance textarea").value.includes("32 pt")');await shot('brand-detail');
 await clickText('完成','document.querySelector(".bl-detail-actions")');await wait('document.querySelector(".bl-brand-card")');await shot('brand-library');
 await clickText('返回项目','document.querySelector(".bl-page")');await delay(400);
 await run('[...document.querySelectorAll(".mode-switch button")].find(b=>b.innerText.includes("无限画布")).click()');await wait('document.querySelector(".canvas-tools")');
 await run('document.querySelector("[aria-label=关联资产文件夹]").click()');await wait('document.querySelector(".asset-folder-picker[open]")');await clickText('调用文件夹','document.querySelector(".asset-folder-picker")');
 await wait('document.querySelectorAll(".react-flow__node").length>=4');await shot('canvas-folder-group');
 assert.ok(calls.length>=1,'brand summary calls explicit model boundary');
 await run('new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent("studio:flush-workspace",{detail:{resolve,reject}})))');
 const persisted=await run('import("/src/storage.ts").then(m=>m.loadWorkspace()).then(s=>({brands:s.brands.length,fonts:s.brands[0].brandFontDocuments,layout:s.brands[0].brandGuidance.layout,assets:s.projects[0].assets.length,links:s.projects[0].linkedAssetFolderIds,nodes:s.projects[0].nodes.length}))');
 assert.equal(persisted.assets,7);assert.deepEqual(persisted.links,['red']);assert.equal(persisted.nodes,4);
 await win.reload();await wait('document.querySelector(".canvas-tools")');await run('document.querySelector("[aria-label=关联资产文件夹]").click()');await wait('document.querySelector(".asset-folder-picker[open]")');await clickText('调用文件夹','document.querySelector(".asset-folder-picker")');
 await run('new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent("studio:flush-workspace",{detail:{resolve,reject}})))');
 assert.equal(await run('import("/src/storage.ts").then(m=>m.loadWorkspace()).then(s=>s.projects[0].assets.length)'),7);
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify({passed:true,gallery,persisted,modelRequests:calls.length,errors},null,2));
 console.log('VISUAL LIBRARY PASS',output);
}).catch(async e=>{failed=true;console.error(e);if(win){await shot('failure').catch(()=>{});console.log((await run('document.body.innerText')).slice(-3500))}}).finally(async()=>{clearTimeout(timeout);win?.destroy();await server?.close();app.exit(failed?1:0)});

