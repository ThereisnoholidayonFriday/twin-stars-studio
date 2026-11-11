// Real Canvas + shared material picker, isolated profile and synthetic local data.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/canvas-materials-smoke');
app.setPath('userData',path.join(output,'profile-'+Date.now()));app.disableHardwareAcceleration();
let server,win;const checks=[],errors=[];const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const run=code=>win.webContents.executeJavaScript(code);
async function wait(code){for(let i=0;i<100;i++){if(await run(`Boolean(${code})`))return;await delay(100)}throw Error('Timeout: '+code)}
async function check(name,code){assert(await run(code),name);checks.push(name)}
const timer=setTimeout(()=>app.exit(1),90000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  await fs.writeFile(path.join(output,'index.html'),'<meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script>');
  await fs.writeFile(path.join(output,'entry.tsx'),`
import React,{useState}from'react';import{createRoot}from'react-dom/client';import Canvas from'/src/components/Canvas';import{ConfirmationProvider}from'/src/components/LifecycleControls';import{makeProject}from'/src/data';import{addCanvas,canvasProject,patchCanvas}from'/src/projectCanvases';import'/src/styles.css';import'/src/chatstars.css';import'/src/apple-ui.css';
const c=document.createElement('canvas');c.width=300;c.height=200;const x=c.getContext('2d');x.fillStyle='#8bafa1';x.fillRect(0,0,300,200);const url=c.toDataURL();
let p=makeProject('项目素材验收','fine');p.assets=['图片一','图片二'].map((name,i)=>{x.fillStyle=i?'#af8b99':'#8bafa1';x.fillRect(0,0,300,200);return{id:'asset-'+i,name,url:c.toDataURL(),width:300,height:200,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()}});p.documents=[{id:'doc',name:'产品要求.txt',status:'ready',content:'保留产品结构及品牌文字'}];p=addCanvas(p,'child','当前子画布');
window.qaNotices=[];window.studioDesktop={services:{onEvent:()=>()=>{},call:async(action)=>action==='memory.query'?{ok:true,data:[]}:{ok:false,error:'离线测试不执行服务'}}};
function App(){const[project,setProject]=useState(p);window.qaProject=project;return <ConfirmationProvider><div className="studio-shell apple-ui canvas-mode sidebar-collapsed" style={{display:'block',height:'100vh'}}><Canvas project={canvasProject(project,'child')} models={[]} onChange={patch=>setProject(current=>patchCanvas(current,'child',patch))} onEdit={()=>{}} onAngle={()=>{}} onNotify={text=>window.qaNotices.push(text)} onSettings={()=>{}} onDetail={()=>{}}/></div></ConfirmationProvider>}createRoot(document.getElementById('root')).render(<App/>);
`);
  const {createServer}=await import('vite');server=await createServer({root:path.resolve('.'),server:{host:'127.0.0.1',port:5238,strictPort:true}});await server.listen();
  session.defaultSession.webRequest.onBeforeRequest((r,done)=>done({cancel:/^https?:/.test(r.url)&&!r.url.startsWith('http://127.0.0.1:5238/')}));
  win=new BrowserWindow({show:false,width:1440,height:960,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message)});
  await win.loadURL('http://127.0.0.1:5238/build-cache/canvas-materials-smoke/index.html');
  await wait(`document.querySelector('[aria-label="选取项目素材"]')`);
  await check('Button sits immediately left of search',`(()=>{const a=document.querySelector('[aria-label="选取项目素材"]'),b=document.querySelector('[aria-label="查找节点"]');return a.nextElementSibling===b&&a.getBoundingClientRect().right<=b.getBoundingClientRect().left&&Math.abs(a.getBoundingClientRect().top-b.getBoundingClientRect().top)<3})()`);
  await fs.writeFile(path.join(output,'canvas-entry.png'),(await win.webContents.capturePage()).toPNG());
  await run(`document.querySelector('[aria-label="选取项目素材"]').click()`);await wait('document.querySelector(".project-materials-dialog[open]")');
  await check('Picker labels its action for the canvas',`document.querySelector('.project-materials-footer .material-primary').textContent==='添加到当前画布'`);
  await run(`document.querySelector('[aria-label="选择图片一"]').click();document.querySelector('[aria-label="选择图片二"]').click()`);await delay(80);
  await run(`Array.from(document.querySelectorAll('[aria-label="素材类型"] button')).find(button=>button.textContent.startsWith('文档')).click()`);await wait(`document.querySelector('[aria-label="选择产品要求.txt"]')`);
  await run(`document.querySelector('[aria-label="选择产品要求.txt"]').click()`);await delay(80);
  await fs.writeFile(path.join(output,'material-picker.png'),(await win.webContents.capturePage()).toPNG());
  await run(`document.querySelector('.project-materials-footer .material-primary').click()`);await wait('window.qaProject.canvases[1].nodes.length===3');
  await check('Multi-selection adds image references and document text to current child canvas only',`(()=>{const p=window.qaProject,n=p.canvases[1].nodes;return p.canvases[0].nodes.length===0&&p.assets.length===2&&n.filter(n=>n.data.kind==='image').every(n=>p.assets.some(a=>a.id===n.data.assetId&&a.url===n.data.url))&&n.some(n=>n.data.kind==='prompt'&&n.data.prompt==='保留产品结构及品牌文字')})()`);
  await wait('!document.querySelector(".project-materials-dialog")');await delay(250);
  await run(`document.querySelector('[aria-label="选取项目素材"]').click()`);await wait('document.querySelector(".project-materials-dialog[open]")');
  await run(`document.querySelector('.project-materials-footer .material-primary').click()`);await wait('!document.querySelector(".project-materials-dialog")');
  await check('Reopening and importing the remembered selection skips all duplicates',`window.qaProject.canvases[1].nodes.length===3&&window.qaNotices.at(-1).includes('已跳过 3 项重复素材')`);
  await run(`document.querySelector('[aria-label="选取项目素材"]').click()`);await wait('document.querySelector(".project-materials-dialog[open]")');
  await run(`Array.from(document.querySelectorAll('[aria-label="素材类型"] button')).find(button=>button.textContent.startsWith('图片')).click()`);await wait(`document.querySelector('[aria-label="预览图片一"]')`);
  await run(`document.querySelector('.project-materials-dialog [aria-label="预览图片一"]').click()`);await wait(`document.querySelector('.project-materials-preview')`);
  await run(`Array.from(document.querySelectorAll('.project-materials-footer button')).find(b=>b.textContent.includes('在画布打开')).click()`);await wait('!document.querySelector(".project-materials-dialog")');
  await check('Preview canvas action also skips an existing image',`window.qaProject.canvases[1].nodes.length===3&&window.qaNotices.at(-1).includes('已跳过 1 项重复素材')`);
  await run('document.querySelectorAll(".canvas-bottom-bar button")[0].click()');await wait('window.qaProject.canvases[1].nodes.length===0');checks.push('One undo removes the complete selection');
  await run('document.querySelectorAll(".canvas-bottom-bar button")[1].click()');await wait('window.qaProject.canvases[1].nodes.length===3');checks.push('Redo restores all selected materials');
  await fs.writeFile(path.join(output,'canvas-added.png'),(await win.webContents.capturePage()).toPNG());
  assert.equal(errors.length,0,errors.join('\n'));
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks,errors},null,2));console.log(JSON.stringify({ok:true,checks}));
  clearTimeout(timer);win.destroy();await server.close();app.exit(0);
}).catch(async error=>{console.error(error);await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:false,error:String(error),checks,errors},null,2));clearTimeout(timer);win?.destroy();await server?.close();app.exit(1)});
