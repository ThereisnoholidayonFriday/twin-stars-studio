const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/reliability-20261113/ui');
app.setPath('userData', path.join(output, 'profile-' + Date.now())); app.disableHardwareAcceleration(); app.on('window-all-closed', () => {});
let server, win; const checks = [], errors = [], blocked = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function wait(code) { for (let i = 0; i < 120; i++) { if (await run(`Boolean(${code})`)) return; await delay(100); } throw new Error('Timeout: ' + code); }
async function check(name, code) { assert(await run(`(async()=>(${code}))()`), name); checks.push(name); }
async function click(text) { await run(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)}&&!b.disabled);if(!b)throw Error('Missing active button: '+${JSON.stringify(text)});b.click()})()`); }
const timer = setTimeout(() => { console.error('UI reliability timeout'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'index.html'), '<meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState,useEffect}from'react';import{createRoot}from'react-dom/client';import SkillRunPanel from'/src/components/SkillRunPanel';import ProjectRunHeader from'/src/components/ProjectRunHeader';import{useDeliverableAssets}from'/src/components/useDeliverableAssets';import CoordinatorQuestions from'/src/components/CoordinatorQuestions';import{initialState,makeProject}from'/src/data';import{saveWorkspace,loadWorkspace}from'/src/storage';import{imageDataSha256}from'/src/runImageSync';import{runSubscriptions}from'/src/runSubscription';import'/src/styles.css';import'/src/components/ProjectConversation.css';import'/src/components/ProjectCoordinator.css';
const p=makeProject('离线故障验收','set');p.id='qa-project';p.skillRunId='qa-run';p.assets=[];p.documents=[];p.linkedFolders=[];
const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;canvas.getContext('2d').fillRect(0,0,20,20);const image=canvas.toDataURL();const hash=await imageDataSha256(image);
window.qaCalls=[];window.qaEvents=new Set();window.qaReadBFail=true;window.qaSaveBFail=true;window.qaSavedIds=[];window.qaOffline=false;
window.qaRun={id:'qa-run',projectId:p.id,status:'paused',workerActive:false,label:'保存已有结果',assets:['A','B','C'].map(assetId=>({assetId,attemptId:'attempt-'+assetId,sha256:hash})),stages:[],coverage:[],attempts:3,settings:{grade:'A',source_export:{enabled:false}},analysisBudget:{version:'v1',limits:{calls:30,tokens:100000,retries:3},used:{calls:10,tokens:50000,retries:1},reportedTokens:45000,missingUsage:1}};
window.qaEmit=()=>window.qaEvents.forEach(fn=>fn({id:'qa-run'}));window.qaPublish=patch=>{window.qaRun={...window.qaRun,...patch};runSubscriptions.publish('qa-run',window.qaRun);};
window.studioDesktop={services:{onEvent:fn=>{window.qaEvents.add(fn);return()=>window.qaEvents.delete(fn);},call:async(action,input)=>{window.qaCalls.push({action,input,time:performance.now()});let data;
if(action==='runs.get'){if(window.qaOffline)return{ok:false,error:'fixture offline'};data=structuredClone(window.qaRun);}
else if(action==='runs.image'){if(input.assetId==='B'&&window.qaReadBFail)return{ok:false,error:'B read failure'};data=image;}
else if(action==='runs.events')data={events:[],cursor:0,hasMore:false};
else if(action==='materials.projectFolders')data=[];
else if(action==='runs.preview-refresh')data={version:'preview-v1',runId:'qa-run',canConfirm:true,files:[{key:'doc',name:'requirements.xlsx',status:'changed',reasons:['Office parser changed'],before:{snippet:{text:'old exact copy'}},after:{snippet:{text:'current exact copy'}}}],summary:{changed:1,reused:2,added:0,removed:0,unreadable:0},migration:{required:true,description:'本地解析器迁移'},affected:{explanation:'仅重新校验变化来源',retained:['历史生成图片与尝试记录'],controls:['产品事实与文案'],approvals:['受影响方案']},additionalAnalysis:{required:true,exactCalls:null,exactCost:null,explanation:'可能需要分析变化文件'}};
else if(action==='runs.refresh'){window.qaPublish({status:'running',workerActive:true,label:'离线挂起的刷新'});return await new Promise(resolve=>{window.qaResolveRefresh=()=>resolve(window.qaRejectRefresh?{ok:false,error:'late refresh timeout'}:{ok:true,data:{...window.qaRun,status:'running',workerActive:true}});});}
else if(action==='runs.pause'){window.qaPublish({status:'paused',workerActive:true});data=window.qaRun;}
else if(action==='runs.stop-wait'){window.qaPublish({status:'paused',workerActive:false});window.qaResolveRefresh?.();data=window.qaRun;}
else if(action==='runs.usage')data={total:10,active:0,uncertain:0,images:3,queries:0,tokens:45000,missingUsage:1,missingCost:10,knownCosts:{},issues:[],rows:[]};
else if(action==='runs.control'){data=window.qaRun;}
else return{ok:false,error:'Unregistered offline operation: '+action};return{ok:true,data};}}};
function App(){const[project,setProject]=useState(p),[conversation,setConversation]=useState(false);window.qaProject=project;window.qaConversation=setConversation;const ids=useDeliverableAssets(project);window.qaDeliverableIds=ids.ids;
useEffect(()=>{const handler=async event=>{const{resolve,reject}=event.detail;try{if(window.qaSaveBFail&&window.qaProject.assets.some(a=>a.name==='B')){throw Error('fixture disk full');}const state=initialState();state.projects=[window.qaProject];state.activeProjectId=p.id;await saveWorkspace(state);window.qaSavedIds=state.projects[0].assets.map(a=>a.name);resolve();}catch(error){reject(error);}};window.addEventListener('studio:flush-workspace',handler);return()=>window.removeEventListener('studio:flush-workspace',handler);},[]);
window.qaSaved=loadWorkspace;return <main><ProjectRunHeader project={project}/><SkillRunPanel project={project} models={[]} onChange={patch=>setProject(old=>({...old,...patch}))} conversation={conversation}/><CoordinatorQuestions project={project} models={[]}/></main>};createRoot(document.getElementById('root')).render(<App/>);
`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5243, strictPort: true, hmr: false } }); await server.listen();
  session.defaultSession.webRequest.onBeforeRequest((request, cb) => { const cancel = /^https?:/.test(request.url) && !request.url.startsWith('http://127.0.0.1:5243/'); if (cancel) blocked.push(request.url); cb({ cancel }); });
  win = new BrowserWindow({ show: false, width: 1320, height: 1000, webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_event, level, text) => { if (level >= 3) errors.push(text); });
  await win.loadURL('http://127.0.0.1:5243/build-cache/reliability-20261113/ui/index.html?qa=reliability-20261113');
  await wait('window.qaSavedIds?.includes("C")');
  await check('A and C are durable despite B read failure', `(await window.qaSaved()).projects[0].assets.map(a=>a.name).join(',')==='A,C'&&document.body.innerText.includes('B read failure')`);
  await check('Four surfaces share the initial run read', `window.qaCalls.filter(c=>c.action==='runs.get').length===1`);
  await run('window.qaReadBFail=false'); await click('仅重试图片同步'); await wait('document.body.innerText.includes("fixture disk full")');
  await check('Failed save is explicit and previously committed images stay durable', `(await window.qaSaved()).projects[0].assets.map(a=>a.name).join(',')==='A,C'`);
  await run('window.qaSaveBFail=false'); await click('仅重试图片同步'); await wait('window.qaSavedIds?.includes("B")');
  await check('Retry saves staged B without another image read', `window.qaCalls.filter(c=>c.action==='runs.image'&&c.input.assetId==='B').length===2&&(await window.qaSaved()).projects[0].assets.length===3`);
  await click('重新读取更新资料与配置'); await wait('document.querySelector(".source-refresh-preview")');
  await check('Refresh first shows exact file migration and impact without starting analysis', `!window.qaCalls.some(c=>c.action==='runs.refresh')&&document.body.innerText.includes('requirements.xlsx')&&document.body.textContent.includes('历史生成图片与尝试记录')`);
  await click('确认变更范围并更新资料'); await wait('typeof window.qaResolveRefresh==="function"');
  await check('Explicit refresh submits the approved preview version', `window.qaCalls.find(c=>c.action==='runs.refresh').input.previewVersion==='preview-v1'`);
  await click('暂停新增调用'); await wait('window.qaCalls.some(c=>c.action==="runs.pause")');
  await click('停止新增调用并中止本地等待'); await wait('window.qaCalls.some(c=>c.action==="runs.stop-wait")');
  await check('Pending refresh cannot block pause or local wait interruption', `window.qaCalls.some(c=>c.action==='runs.refresh')&&window.qaRun.status==='paused'&&!window.qaRun.workerActive`);
  await delay(100); await check('Late refresh result does not restore stale running state', `!document.body.innerText.includes('正在暂停，等待当前请求结束')&&!document.querySelector('[aria-label="执行控制"] button')`);
  await run('window.qaResolveRefresh=undefined;window.qaRejectRefresh=true'); await click('重新读取更新资料与配置'); await wait('document.querySelector(".source-refresh-preview")'); await click('确认变更范围并更新资料'); await wait('typeof window.qaResolveRefresh==="function"'); await click('停止新增调用并中止本地等待'); await delay(100);
  await check('A stale interrupted refresh error cannot replace the current paused state', `!document.body.textContent.includes('late refresh timeout')&&window.qaRun.status==='paused'`);
  await run(`window.qaConversation(true);window.qaPublish({status:'running',workerActive:true});`); await wait('document.querySelector(".project-run-summary")');
  await check('Conversation exposes independent pause, stop and analysis budget', `['暂停新增调用','停止新增调用并中止本地等待','分析 10/30 次'].every(t=>document.body.innerText.includes(t))`);
  await run(`window.qaPublish({status:'blocked',workerActive:false,failure:{kind:'validation',message:'真实校验问题'}});window.qaOffline=true;window.qaEmit()`); await wait('document.body.innerText.includes("fixture offline")');
  await run('window.qaOffline=false;window.qaEmit()'); await wait('!document.body.innerText.includes("fixture offline")');
  await check('Recovered connection clears only communication error and retains task failure', `document.body.innerText.includes('真实校验问题')`);
  await run(`window.qaPublish({failure:{kind:'model_unknown',requestId:'request-owner',ownerRunId:'owner-run',ownerProjectId:'owner-project',message:'共享请求未知'}})`); await wait('document.body.innerText.includes("owner-project")');
  await check('Shared unknown has owner guidance and no consumer retry authorization', `!document.body.innerText.includes('确认后重试这次分析')&&document.body.innerText.includes('owner-run')`);
  await fs.writeFile(path.join(output, 'recovery.png'), (await win.webContents.capturePage()).toPNG());
  await run(`window.qaPublish({failure:{kind:'validation',code:'ANALYSIS_BUDGET_EXHAUSTED',recovery:'extend-analysis-budget',message:'分析预算耗尽'}})`); await wait('document.querySelector("[aria-label=追加分析预算]")');
  await run(`(()=>{const e=document.querySelector('[aria-label="追加分析预算"] input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);await click('确认追加上述分析额度');
  await check('Budget extension sends only explicit positive allowance and bound version', `(()=>{const call=window.qaCalls.find(c=>c.action==='runs.control');return call.input.value.version==='v1'&&call.input.value.calls===2&&!('tokens'in call.input.value)&&!('retries'in call.input.value)})()`);
  await check('Offline harness never invokes a model or generation service', `!window.qaCalls.some(c=>/generate|model|chat|tasks.submit|coordinator.start/.test(c.action))`);
  assert.equal(errors.length, 0, errors.join('\n'));
  const calls = await run('window.qaCalls'); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, errors, blocked, calls }, null, 2));
  console.log(JSON.stringify({ ok: true, checks })); clearTimeout(timer); win.destroy(); await Promise.race([server.close(), delay(3000)]); app.exit(0);
}).catch(async error => { console.error(error); await fs.mkdir(output, { recursive: true }); if (win) await fs.writeFile(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: String(error), checks, errors, blocked }, null, 2)); clearTimeout(timer); win?.destroy(); await Promise.race([server?.close(), delay(3000)]); app.exit(1); });
