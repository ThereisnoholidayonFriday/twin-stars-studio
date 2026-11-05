const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {createFolderReader}=require('../desktop/folder-reader.cjs');
const root=path.resolve(__dirname,'..'),output=path.join(root,'build-cache/project-research-smoke');
app.setPath('userData',path.join(output,'profile'));app.disableHardwareAcceleration();
let win,server;const checks=[];const delay=ms=>new Promise(r=>setTimeout(r,ms));
const evaluate=s=>win.webContents.executeJavaScript(s);
async function waitFor(s){for(let i=0;i<150;i++){if(await evaluate(s))return;await delay(100)}throw Error('Timed out: '+s)}
async function fill(text){await evaluate(`(()=>{const e=document.querySelector('.wb-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);await delay(100)}
const timer=setTimeout(()=>{console.error('research UI timeout');app.exit(1)},90000);
app.whenReady().then(async()=>{
 await fs.mkdir(path.join(output,'materials'),{recursive:true});await fs.writeFile(path.join(output,'materials/需求.txt'),'产品编号 RZ-810，颜色深蓝。');
 const reader=createFolderReader(path.join(output,'profile')),folder=await reader.grant(path.join(output,'materials'));
 ipcMain.handle('qa:choose',()=>({ok:true,folder}));ipcMain.handle('qa:file',async(_e,id,input)=>({ok:true,...await reader.tool(id,input)}));
 ipcMain.handle('qa:web',async(_e,id,input)=>({ok:true,url:input.url,text:'公开网页实际正文 QA-WEB-810'}));
 const preload=path.join(output,'preload.cjs');await fs.writeFile(preload,`const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{updates:{getState:async()=>({status:'unsupported',version:'qa',autoCheck:false}),onState:()=>()=>{}},folder:{choose:()=>ipcRenderer.invoke('qa:choose'),tool:(id,input)=>ipcRenderer.invoke('qa:file',id,input)},web:{tool:(id,input)=>ipcRenderer.invoke('qa:web',id,input),cancel:async()=>({ok:true})}});`);
 const{createServer}=await import('vite');server=await createServer({root,server:{host:'127.0.0.1',port:5204,strictPort:true}});await server.listen();
 win=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{preload,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
 win.webContents.on('console-message',e=>{if(e.level==='error')console.error(e.message)});
 await win.loadURL('http://127.0.0.1:5204/?qa=project-research');await waitFor('document.querySelectorAll("button").length>10');
 await evaluate(`(async()=>{const{initialState,makeProject}=await import('/src/data.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('项目资料助手','set');p.id='research';p.mode='workbench';p.autoRunPaused=true;p.messages=[];p.tasks=[];p.assets=[];p.documents=[];p.participantModelIds=['reader'];s.models=[{id:'reader',name:'资料助手',provider:'本机测试',protocol:'openai',category:'reasoning',baseUrl:'http://127.0.0.1:9/v1',modelId:'reader',status:'unverified',capabilities:['text','vision'],concurrency:1}];s.projects=[p];s.personas=[];s.view='workbench';s.activeMode='workbench';s.activeProjectId=p.id;s.lastProjectByMode={workbench:p.id};await saveWorkspace(s)})()`);
 await win.reload();await waitFor('!!document.querySelector(".wb-link-folder")');
 await evaluate(`(()=>{const original=window.fetch.bind(window);window.qaCalls=[];window.fetch=async(url,options)=>{if(String(url)!=='/api/studio/model')return original(url,options);const b=JSON.parse(options.body);window.qaCalls.push(b);const last=b.messages?.at(-1)?.content||'';let text;if(last.includes('QA-WEB-810'))text=JSON.stringify({answer:'依据网页：QA-WEB-810。'});else if(last.includes('RZ-810'))text=JSON.stringify({answer:'依据需求.txt：产品编号 RZ-810，深蓝。'});else if(last.includes('https://example.com'))text=JSON.stringify({tool:'read_webpage',url:'https://example.com'});else text=JSON.stringify({tool:'read_file',path:'需求.txt'});return new Response(JSON.stringify({data:{ok:true,text,elapsedMs:1}}),{headers:{'content-type':'application/json'}})}})()`);
 await fill('请读文件夹里的产品编号');await evaluate(`document.querySelector('.wb-link-folder').click()`);await waitFor('!!document.querySelector(".wb-folder-chip")');
 assert.equal(await evaluate(`document.querySelector('.wb-composer textarea').value`),'请读文件夹里的产品编号');checks.push('visible folder entry preserves draft');
 await evaluate(`document.querySelector('.wb-send').click()`);await waitFor(`document.body.innerText.includes('依据需求.txt：产品编号 RZ-810')`);checks.push('actual local file contents returned through agent loop');
 await fill('读取 https://example.com 的网页');await evaluate(`document.querySelector('.wb-send').click()`);await waitFor(`document.body.innerText.includes('依据网页：QA-WEB-810')`);checks.push('web tool available in normal conversation');
 await evaluate(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
 const saved=await evaluate(`import('/src/storage.ts').then(m=>m.loadWorkspace())`);assert.equal(saved.projects[0].linkedFolder.id,folder.id);assert(saved.projects[0].folderMemories.reader.sources.some(s=>s.includes('需求.txt')));checks.push('folder grant and source records persisted');
 await fs.writeFile(path.join(output,'workbench.png'),(await win.webContents.capturePage()).toPNG());
 await win.setSize(820,900);await delay(250);await fs.writeFile(path.join(output,'workbench-narrow.png'),(await win.webContents.capturePage()).toPNG());
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks},null,2));console.log(JSON.stringify({ok:true,checks}));await server.close();clearTimeout(timer);app.exit(0);
}).catch(async e=>{console.error(e);await fs.writeFile(path.join(output,'error.txt'),String(e)).catch(()=>{});await server?.close();clearTimeout(timer);app.exit(1)});
