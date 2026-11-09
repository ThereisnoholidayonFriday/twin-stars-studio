// Isolated actual React components. Synthetic fixtures, no production profile or model calls.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/scoped-modules-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now())); app.disableHardwareAcceleration();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, win; const errors = [], checks = [];
const timer = setTimeout(() => { console.error('Scoped UI timeout'); app.exit(1); }, 180000);
const run = code => win.webContents.executeJavaScript(code);
async function waitFor(code) { for(let i=0;i<150;i++){ if(await run(`Boolean(${code})`)) return; await delay(100); } throw Error('UI timeout: '+code); }
async function check(name, code) { assert(await run(code), name); checks.push(name); }
async function click(text, scope='document') { await run(`Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})?.click()`); await delay(100); }
async function field(selector, value) { await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing input');Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`); await delay(100); }
async function shot(name) { await delay(150); await fs.writeFile(path.join(output,name+'.png'),(await win.webContents.capturePage()).toPNG()); }
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  await fs.writeFile(path.join(output,'index.html'),'<!doctype html><html lang="zh"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output,'entry.tsx'),`
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import Workbench from'/src/components/Workbench';import LibraryHub from'/src/components/LibraryHub';import BrandLibrary from'/src/components/BrandLibrary';import ProjectMaterials from'/src/components/ProjectMaterials';import AssetCollectionDialog from'/src/components/AssetCollectionDialog';import{ConfirmationProvider}from'/src/components/LifecycleControls';import{makeProject,initialState}from'/src/data';import{createBrand,saveBrand}from'/src/brandLibrary';import'/src/styles.css';import'/src/chatstars.css';
const stamp=new Date().toISOString(),project=makeProject('四模块验收 · 合成项目','set',true);project.id='qa';project.kind='decision';project.skillRunId='qa-run';project.stage='production';project.messages=[];project.documents=[];
project.assets=project.assets.map((a,i)=>({...a,id:'skill-attempt-'+i,origin:'workbench',status:'pending'}));
const task=(i)=>({assetId:'A0'+(i+1),attemptId:'attempt-'+i,width:1200,height:1200,deliverable:true,inScope:true,used:1,ceiling:3,remaining:2,status:i?'needs_repair':'passed',reviewed:!i,selfChecked:true,issues:i?['文字位置需调整']:[],history:[{attemptId:'attempt-'+i,ordinal:1,status:'completed',selected:true}],details:{requirements:[{requirement_id:'R1',text:'保留产品轮廓'}],copies:[{copy_id:'C1',text:'把舒适，留给自己'}],prompt:{text:'合成验收完整提示词：保留产品，使用自然日光。'},review:{current:true,independent:true,record:{status:i?'repair':'passed'}}}});
let currentRun={id:'qa-run',status:'paused',updatedAt:stamp,label:'已暂停，当前制作范围保留',skillVersion:'UI 验收数据',stepMode:'auto',attempts:2,assets:[task(0),task(1)],assetTasks:[task(0),task(1)],settings:{grade:'A',source_export:{enabled:false}},stages:[{key:'intake',title:'读取资料',status:'complete'},{key:'production',title:'批量制作',status:'active',next:'独立终检与交付'}],coordinator:{goal:'合成项目交互验收',roles:[],productReferences:2,requirements:1,exactCopies:1,selectedAssets:2,reviewedAssets:1},coverage:[{file:'验收资料.txt',total:2,analyzed:2}],storage:{state:'committed',pendingWrites:0,lastCommittedAt:stamp},outline:{directions:{directions:['D1','D2','D3'].map(direction_id=>({direction_id,name:'自然留白',core_concept:'合成方向',visual_organization:'图文分区'}))},plan:{assets:[]}}};
window.qaCalls=[];const listeners=new Set();window.qaRun=(patch)=>{currentRun={...currentRun,...patch};listeners.forEach(f=>f({id:'qa-run'}));};
window.studioDesktop={services:{onEvent:f=>{listeners.add(f);return()=>listeners.delete(f)},call:async(action,input)=>{window.qaCalls.push({action,input});if(action==='runs.get')return{ok:true,data:currentRun};if(action==='runs.retry-save'){window.qaRun({status:'paused',failure:undefined,storage:{state:'committed',pendingWrites:0,lastCommittedAt:stamp}});return{ok:true,data:currentRun}};if(action==='runs.confirm'){window.qaRun({status:'paused',waiting:null});return{ok:true,data:currentRun}};if(action==='runs.control')return{ok:true,data:currentRun};if(action==='runtime.status')return{ok:true,data:{state:'idle',mode:'process'}};if(action.startsWith('diagnostics.'))return{ok:true,data:null};if(action==='memory.query')return{ok:true,data:[]};return{ok:false,error:'验收禁止调用 '+action};}}};
let initial={...initialState(),projects:[project],activeProjectId:project.id,models:[],assetCategories:[{id:'cat',name:'产品摄影'}],assetFolders:[{id:'folder',name:'自然光素材',categoryId:'cat'}],sharedAssets:project.assets.map((a,i)=>({...a,id:'shared-'+i,name:'共享图片 '+i,folderId:'folder',tags:['夏日'],sourceProjectId:project.id,sourceAssetId:a.id}))};const brand=createBrand('验收品牌');initial.brands=[];initial=saveBrand(initial,{...brand,brandGuidance:{fonts:'',icons:'',layout:'四周留白',colors:'暖白背景'}});
function App(){const[state,setState]=useState(initial),[page,setPage]=useState('workbench'),[section,setSection]=useState('shared'),[selectedProject,setSelectedProject]=useState(''),[materials,setMaterials]=useState(false),[collect,setCollect]=useState(null);const p=state.projects[0];const patch=x=>setState(s=>({...s,projects:s.projects.map(v=>v.id===p.id?{...v,...x}:v)}));window.qaState=state;return <ConfirmationProvider><nav style={{padding:8,display:'flex',gap:16,background:'#fff',position:'relative',zIndex:1}}>{['workbench','shared','projects','brand'].map(id=><button key={id} onClick={()=>{setPage(id);if(['shared','projects'].includes(id))setSection(id)}}>{id}</button>)}<button onClick={()=>setMaterials(true)}>打开项目素材</button></nav><div style={{height:'calc(100vh - 44px)',overflow:'auto'}}>{page==='workbench'?<Workbench project={p} models={[]} personas={[]} onChange={patch} onCanvas={()=>{}} onEdit={()=>{}} onAngle={()=>{}} onNotify={()=>{}} onSettings={()=>{}}/>:page==='brand'?<BrandLibrary state={state} project={p} onUpdate={setState} onNotify={()=>{}}/>:<LibraryHub state={state} section={section} selectedProjectId={selectedProject} onSection={setSection} onProject={setSelectedProject} onUpdate={setState} onNotify={()=>{}} onRenameProject={()=>{}} onManageProject={()=>{}}><p>素材详情验收</p></LibraryHub>}{materials&&<ProjectMaterials project={p} getProject={()=>p} onChange={patch} onClose={()=>setMaterials(false)} onReference={()=>{}} onCanvas={()=>{}} onEdit={()=>{}} onManageFolders={()=>{}} onCollect={assets=>{setMaterials(false);setCollect(assets.map(a=>a.id))}}/>}{collect&&<AssetCollectionDialog state={state} projectId={p.id} assetIds={collect} onUpdate={setState} onNotify={()=>{}} onClose={()=>setCollect(null)}/>}</div></ConfirmationProvider>}createRoot(document.getElementById('root')).render(<App/>);
`);
  const {createServer}=await import('vite'); server=await createServer({root:path.resolve('.'),server:{host:'127.0.0.1',port:5229,strictPort:true}});await server.listen();
  session.defaultSession.webRequest.onBeforeRequest((request,callback)=>callback({cancel:/^https?:/.test(request.url)&&!request.url.startsWith('http://127.0.0.1:5229/')}));
  win=new BrowserWindow({show:false,width:1440,height:1080,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message)});
  await win.loadURL('http://127.0.0.1:5229/build-cache/scoped-modules-smoke/index.html');
  await waitFor('document.querySelector(".project-coordinator-chip")');
  await run('document.querySelector(".project-coordinator-chip").click()');
  await waitFor('document.querySelector(".run-deliverables")');
  await check('Merged flow and memory only',`[...document.querySelectorAll('.coordinator-tabs button')].map(e=>e.textContent).join('|')==='项目流程|项目记忆'`);
  await check('Real stage contains asset tasks',`document.querySelector('.coordinator-workspace').textContent.includes('A01')`);
  await shot('01-coordinator-production');
  await run(`document.querySelectorAll('.wb-stages button')[2].click()`);await delay(100);
  await check('Browsing does not mutate active project stage',`window.qaState.projects[0].stage==='production' && document.querySelector('.coordinator-direction-grid')!==null`);
  await click('项目记忆',`document.querySelector('.coordinator-tabs')`);
  await check('Memory is inline',`document.querySelector('.project-memory-embedded')!==null && document.querySelectorAll('dialog[open]').length===0`);
  await click('添加固定要求');await field('.project-memory-entry textarea','验收草稿保留');
  await click('项目流程',`document.querySelector('.coordinator-tabs')`);
  await click('项目记忆',`document.querySelector('.coordinator-tabs')`);await check('Memory draft survives tab browsing',`document.querySelector('.project-memory-entry textarea').value==='验收草稿保留'`);await click('项目流程',`document.querySelector('.coordinator-tabs')`);
  await check('Return preserves inspected stage',`document.querySelectorAll('.wb-stages button')[2].classList.contains('active')`);
  await run(`window.qaRun({status:'waiting',waiting:{kind:'options',version:'v-options'},gradeInfo:{document_grades:[]},briefDefaults:{public_query:'合成摄影'}})`);await waitFor(`document.querySelector('.cq-options-form')`);await click('确认选项并继续');await check('Central options do not invent default approval',`!window.qaCalls.some(x=>x.action==='runs.confirm')`);await run(`document.querySelectorAll('.cq-options-form fieldset').forEach(e=>e.querySelector('input').click())`);await click('确认选项并继续');await check('Central options submit one explicit decision',`window.qaCalls.filter(x=>x.action==='runs.confirm').length===1&&window.qaCalls.find(x=>x.action==='runs.confirm').input.choices.grade==='S'`);
  await run(`window.qaRun({status:'blocked',failure:{kind:'storage',message:'验收模拟写入占用',recovery:'retry-save'},storage:{state:'failed',recoverable:true,pendingWrites:1}})`);
  await waitFor(`document.body.innerText.includes('仅重试保存结果')`);
  await check('Pending save blocks rereading configuration',`[...document.querySelectorAll('button')].find(b=>b.textContent==='重新读取更新资料与配置').disabled`);
  await click('仅重试保存结果');
  await waitFor(`!document.body.innerText.includes('仅重试保存结果')`);
  await check('Save recovery never dispatches resume',`window.qaCalls.some(x=>x.action==='runs.retry-save')&&!window.qaCalls.some(x=>x.action==='runs.resume')`);
  await run(`window.qaRun({status:'blocked',failure:{kind:'model_unknown',requestId:'request-a',message:'原请求待核对'}})`);await waitFor(`document.querySelector('.coordinator-recovery input')`);await run(`document.querySelector('.coordinator-recovery input').click()`);await run(`window.qaRun({failure:{kind:'model_unknown',requestId:'request-b',message:'下一请求待核对'}})`);await delay(100);await check('Unknown request acknowledgement is bound to current request',`!document.querySelector('.coordinator-recovery input').checked`);
  await run(`window.qaRun({status:'paused',failure:undefined})`);await delay(100);
  await click('返回当前项目');await click('shared');
  await waitFor('document.querySelector(".library-search input")||document.querySelector("input[placeholder*=搜索资产]")');
  await field('input[placeholder*=搜索资产]','自然光素材');
  await check('Folder search explains matches',`document.body.innerText.includes('文件夹')&&document.body.innerText.includes('共享图片 0')`);
  await shot('02-assets');await click('projects');await shot('03-material-projects');
  await click('打开项目素材');await waitFor('document.querySelector(".project-materials-dialog")');
  await click('选择当前结果');
  await check('Materials supports batch export and collection',`[...document.querySelectorAll('button')].some(b=>b.textContent==='收藏所选图片'&&!b.disabled)&&[...document.querySelectorAll('button')].some(b=>b.textContent==='导出所选'&&!b.disabled)`);
  await shot('04-material-selection');
  await run(`document.querySelector('.project-materials-dialog').dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true}))`);await delay(150);
  await click('brand');await waitFor('document.querySelector(".bl-brand-card")');
  await run(`document.querySelector('.bl-card-open').click()`);await delay(100);
  await click('预览应用影响');
  await check('Brand application requires impact preview',`document.querySelector('[aria-label="品牌应用影响预览"]')!==null&&!window.qaState.projects[0].brandProfileVersion`);
  await shot('05-brand-impact');await click('确认应用到当前项目');
  await check('Brand version captured on explicit apply',`window.qaState.projects[0].brandProfileVersion>0`);
  await click('全部品牌');await click('新建品牌');await field('#bl-new-name','第二品牌');await click('完成创建');
  await check('New brand returns to independent cards',`document.querySelectorAll('.bl-brand-card').length===2&&!document.querySelector('.bl-editor-fieldset')`);
  await check('No live model transport called',`!window.qaCalls.some(x=>/models|generate|image/.test(x.action))`);
  assert.equal(errors.filter(message=>!message.includes('favicon')).length,0,errors.join('\n'));
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({checks,errors,scope:'Actual React UI; mocked services; isolated profile; no user data or paid model calls'},null,2));
  console.log(JSON.stringify({passed:checks.length,output}));
}).catch(async error=>{console.error('FAILED',error);console.error(errors);if(win){console.error((await run('document.body.innerText')).slice(0,3000));await shot('failure');}process.exitCode=1}).finally(async()=>{clearTimeout(timer);win?.destroy();await server?.close();app.exit(process.exitCode||0)});
