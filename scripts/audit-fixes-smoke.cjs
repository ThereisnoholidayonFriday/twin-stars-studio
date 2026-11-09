// Offline acceptance with real Chromium, IndexedDB and Web Workers; no user profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/audit-fixes-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now())); app.disableHardwareAcceleration();
let win, server;
const evaluate = code => win.webContents.executeJavaScript(code);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(code) { for (let i=0;i<300;i++) { if (await evaluate(code)) return; await pause(50); } throw Error('Timeout: '+code); }
const timer = setTimeout(() => app.exit(1), 150000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive:true });
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import ProjectMaterials from '/src/components/ProjectMaterials';import{makeProject,initialState}from'/src/data';
import{createProjectExport}from'/src/utils';import{createProjectBundle,importProjectBundle}from'/src/projectBundle';
import{saveLocalFile,readLocalFile}from'/src/localLibrary';
import{saveWorkspace,backupWorkspaceForRecovery,loadWorkspaceBackup,inspectWorkspaceStorage}from'/src/storage';
import{buildEditorPhotoshopDocument}from'/src/imageEditorTools';import{encodePhotoshop}from'/src/photoshopExport';
import{searchMaterials}from'/src/materialSearch';
import{zipSync,unzipSync,strFromU8,strToU8}from'fflate';import'/src/styles.css';
const project={...makeProject('Synthetic repairs','fine',false),linkedFolders:[{id:'folder',name:'Synthetic',path:'D:/synthetic',category:'产品资料'}]};
window.studioDesktop={services:{onEvent:()=>()=>{},call:()=>new Promise(resolve=>{window.releaseRead=()=>resolve({ok:true,data:{status:'ready',files:[],warnings:[]}})})}};
function Fixture(){const[open,setOpen]=useState(true);window.auditClosed=!open;return <><button id="reopen" onClick={()=>setOpen(true)}>Reopen</button>{open&&<ProjectMaterials project={project} getProject={()=>project} onChange={()=>{}} onClose={()=>setOpen(false)} onReference={()=>{}} onCanvas={()=>{}} onEdit={()=>{}} onManageFolders={()=>{}}/>}</>};createRoot(document.getElementById('root')).render(<Fixture/>);
window.runDataChecks=async()=>{
 const assert=(ok,message)=>{if(!ok)throw Error(message)};
 const original=new File(['%PDF-1.4 synthetic original bytes'],'manual.pdf',{type:'application/pdf'});
 const saved=await saveLocalFile(original);const p={...project,linkedFolders:undefined,documents:[{id:'doc',name:original.name,type:original.type,size:original.size,status:'parsed',content:'完整解析正文',storageKey:saved.storageKey}]};
 assert(createProjectExport(p).attachmentNotice,'parsed document warning');
 const bundle=await createProjectBundle(p);assert(bundle.missing.length===0,'original missing');
 const restored=await importProjectBundle(new File([bundle.bytes],'project.zip'));
 assert(restored.project.documents[0].storageKey!==saved.storageKey,'fresh local key');
 assert(await(await readLocalFile(restored.project.documents[0].storageKey)).text()===await original.text(),'binary roundtrip');
 assert(restored.project.autoRunPaused===true&&!restored.project.skillRunId,'no imported execution authority');
 const broken=unzipSync(bundle.bytes);broken['originals/0.bin']=strToU8('corrupted');let rejected=false;
 try{await importProjectBundle(new File([zipSync(broken)],'corrupt.zip'))}catch(e){rejected=e.message.includes('校验失败')}assert(rejected,'reject corrupted original');
 const s=initialState();await saveWorkspace({...s,auditPayload:'A'.repeat(65536)});await backupWorkspaceForRecovery();
 await saveWorkspace({...s,auditPayload:'B'.repeat(65536)});await inspectWorkspaceStorage(true);
 assert((await loadWorkspaceBackup('recovery-backup')).auditPayload[0]==='A','recovery point retained');
 await backupWorkspaceForRecovery();const before=await inspectWorkspaceStorage();assert(before.unusedCount>=1,'old payload reclaimable');
 const cleaned=await inspectWorkspaceStorage(true);assert(cleaned.unusedBytes>=65536,'released bytes');assert((await inspectWorkspaceStorage()).unusedCount===0,'no orphan values');
 return{bundleOriginals:bundle.originals,binaryRoundtrip:true,corruptionRejected:true,backupRetained:true,reclaimedBytes:cleaned.unusedBytes};
};
window.runSearchChecks=async()=>{
 const docs=Array.from({length:1000},(_,i)=>({id:String(i),name:'Document '+i,type:'text/plain',size:65536,status:'parsed',content:'Long document '.repeat(5000)+(i===999?' UNIQUE_NEEDLE':'')}));
 let ticks=0;const interval=setInterval(()=>ticks++,5),start=performance.now();
 const found=await searchMaterials(docs,'unique_needle',new AbortController().signal);clearInterval(interval);
 if(found.length!==1||found[0].id!=='999')throw Error('Long document search result incorrect');
 return{documents:docs.length,characters:docs.reduce((n,d)=>n+d.content.length,0),elapsedMs:performance.now()-start,responsiveTicks:ticks};
};
window.runPsdChecks=async()=>{
 const width=1024,height=1024,canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');ctx.fillStyle='#218060';ctx.fillRect(0,0,width,height);
 const composite=ctx.getImageData(0,0,width,height);ctx.clearRect(0,0,width,height);ctx.fillStyle='#fff';ctx.font='32px Arial';ctx.fillText('Editable text',60,100);
 const text=ctx.getImageData(0,0,width,height);
 const layers=[{id:'base',type:'image',name:'Hidden original',visible:false,width,height,x:0,y:0},{id:'text',type:'text',name:'Editable text',visible:true,text:'Editable text',width:500,height:100,x:60,y:60,fontSize:32,fill:'#ffffff'}];
 const make=()=>buildEditorPhotoshopDocument(layers,new Map([['base',new ImageData(new Uint8ClampedArray(composite.data),width,height)],['text',new ImageData(new Uint8ClampedArray(text.data),width,height)]]),new ImageData(new Uint8ClampedArray(composite.data),width,height));
 let ticks=0;const interval=setInterval(()=>ticks++,5);const start=performance.now();
 const psd=await encodePhotoshop(make(),false,new AbortController().signal);const psb=await encodePhotoshop(make(),true,new AbortController().signal);clearInterval(interval);
 const abort=new AbortController();const pending=encodePhotoshop(make(),false,abort.signal);abort.abort();let cancelled=false;try{await pending}catch(e){cancelled=e.name==='AbortError'}
 const base64=buffer=>{let str='';for(const b of new Uint8Array(buffer))str+=String.fromCharCode(b);return btoa(str)};
 return{psd:base64(psd),psb:base64(psb),ticks,elapsedMs:performance.now()-start,cancelled};
};
`);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({root,configFile:false,cacheDir:path.join(output,'vite-cache'),plugins:[react(),{name:'audit-fixes',configureServer(vite){vite.middlewares.use('/audit-fixes',async(_req,res)=>{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/audit-fixes','<!doctype html><html><meta charset="utf-8"><div id="root"></div><script type="module" src="/build-cache/audit-fixes-smoke/entry.tsx"></script></html>'));});}}],optimizeDeps:{entries:['build-cache/audit-fixes-smoke/entry.tsx']},server:{host:'127.0.0.1',port:0,watch:null}});
  await server.listen();const origin=new URL(server.resolvedUrls.local[0]).origin;
  win=new BrowserWindow({show:false,width:1366,height:768,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.webContents.on('console-message', (_event, details) => { if (details.level >= 2 || details.level === 'error') console.error(details.message); });
  win.webContents.session.webRequest.onBeforeRequest((details,done)=>done({cancel:!details.url.startsWith(origin)&&!/^(data|blob):/.test(details.url)}));
  await win.loadURL(origin+'/audit-fixes?qa=audit-fixes');await wait('!!window.releaseRead && !!document.querySelector("dialog[open]")');
  assert.equal(await evaluate('document.querySelector("[aria-label=关闭项目素材]").disabled'),false);
  win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await wait('window.auditClosed===true');await evaluate('window.releaseRead();document.getElementById("reopen").click()');await wait('!!document.querySelector("dialog[open]")');
  await evaluate('document.querySelector("[aria-label=关闭项目素材]").click();window.releaseRead()');
  const data=await evaluate('window.runDataChecks()');const psd=await evaluate('window.runPsdChecks()');const search=await evaluate('window.runSearchChecks()');assert(search.responsiveTicks>0);
  assert(psd.cancelled);assert(psd.ticks>1,'main thread must remain responsive during encoding');
  const parser=require('ag-psd');const canvas=require('@napi-rs/canvas');parser.initializeCanvas(canvas.createCanvas);
  for(const format of ['psd','psb']){const bytes=Buffer.from(psd[format],'base64');await fs.writeFile(path.join(output,'fixture.'+format),bytes);const doc=parser.readPsd(bytes);assert.equal(doc.children.length,2);assert.equal(doc.children[0].hidden,true);assert.equal(doc.children[1].text.text,'Editable text');}
  delete psd.psd;delete psd.psb;
  const report={ok:true,paidCalls:0,dialogCloseDuringLoad:true,dialogReopened:true,...data,photoshopWorker:psd,search};
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  clearTimeout(timer);win.destroy();await server.close();app.exit(0);
}).catch(async error=>{console.error(error);await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'failure.txt'),error.stack);clearTimeout(timer);win?.destroy();await server?.close();app.exit(1);});
