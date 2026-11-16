const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/direction-layout-20261116');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const checks = [], errors = [], measurements = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 120; i++) { if (await run(`Boolean(${code})`)) return; await delay(100); }
  throw new Error('Timeout: ' + code);
}
async function aligned(label, selectors) {
  const rows = await run(`(${JSON.stringify(selectors)}).map(selector => ({selector, boxes:[...document.querySelectorAll('.direction-board > article')].map(card => {const r=card.querySelector(selector)?.getBoundingClientRect();return r?{top:r.top,height:r.height,width:r.width}:null;})}))`);
  measurements.push({ label, rows });
  for (const { selector, boxes } of rows) {
    assert(boxes.every(Boolean), label + ': missing ' + selector);
    assert(Math.max(...boxes.map(b => b.top)) - Math.min(...boxes.map(b => b.top)) < 1, label + ': ' + selector);
  }
  checks.push(label);
}
async function screenshot(name) {
  await run(`document.querySelector('.direction-media').scrollIntoView({block:'start',behavior:'instant'})`);
  await delay(100);
  await fs.writeFile(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
const timer = setTimeout(() => { console.error('Direction layout timed out'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'index.html'), '<meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import ProjectFlowDemo from'/src/components/ProjectFlowDemo';import CoordinatorQuestions from'/src/components/CoordinatorQuestions';
import{makeFlowDemoProject,demoDirections}from'/src/projectFlowDemo';import'/src/styles.css';import'/src/apple-ui.css';
const project=makeFlowDemoProject();project.workflowDemo={...project.workflowDemo,step:5,grade:'S',sampleVersions:{D1:2,D2:1,D3:1},directionNotes:{D1:'修改为高级一点的半山别墅，高端生活，大空间。保留原有产品结构与准确文案。'}};
const image=(w,h,color)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="'+color+'"/></svg>');
const ids=['D1-main-visual-with-a-long-asset-identifier-to-check-wrapping','D2-A1','D3-A1'];
const assets=ids.map((assetId,i)=>({assetId,directionId:'D'+(i+1),attemptId:'fixture-'+i,selfChecked:true,width:[1200,1200,800][i],height:[1200,1800,400][i]}));
const realProject={...project,assets:assets.map((a,i)=>({id:'skill-'+a.attemptId,url:image(a.width,a.height,['#dccbb7','#a8bdb7','#a4b5c9'][i]),width:a.width,height:a.height,origin:'workbench',status:'pending',version:1,name:a.assetId,createdAt:new Date().toISOString()}))};
const fixture={id:'layout-only',status:'waiting',skillVersion:'6.0-commercial-v1-studio.3',waiting:{kind:'direction',version:'fixture-v1'},settings:{grade:'S'},assets,assetTasks:assets.map(a=>({...a,used:1,ceiling:4,remaining:3})),outline:{directions:{directions:demoDirections.map((d,i)=>({direction_id:d.id,name:d.name,core_concept:d.concept,visual_organization:d.expression,photography_or_expression:i===0?'自然光静物摄影，展示产品完整结构和细节，不改变面料。':'自然光摄影',style_rules:{color:'浅色',lighting:'柔和自然光',materials:'真实面料',typography:'清晰标题'},set_rhythm:'全貌 → 细节 → 场景',protected_items:['产品结构','指定文案'],design_controls:{design_read:'保持统一的光线与产品身份。'}}))},plan:{assets:[]}}};
window.studioDesktop={services:{onEvent:()=>()=>{},call:async()=>{throw Error('No service call allowed in layout verification')}}};
function App(){const[p,setP]=useState(project),[real,setReal]=useState(false);window.qaReal=setReal;window.qaPatch=patch=>setP(v=>({...v,workflowDemo:{...v.workflowDemo,...patch}}));return <main style={{maxWidth:1100,margin:'0 auto',padding:24}}>{real?<CoordinatorQuestions project={realProject} models={[]} run={fixture} layout="form"/>:<ProjectFlowDemo project={p} onChange={patch=>setP(v=>({...v,...patch}))}/>}</main>};createRoot(document.getElementById('root')).render(<App/>);`);
  const { createServer } = await import('vite');
  server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  session.defaultSession.webRequest.onBeforeRequest((request, callback) => callback({ cancel: /^https?:/.test(request.url) && !request.url.startsWith(origin + '/') }));
  win = new BrowserWindow({ show: false, width: 1498, height: 1244, webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  await win.loadURL(origin + '/build-cache/direction-layout-20261116/index.html');
  await waitFor('document.querySelectorAll(".demo-artwork").length===3');
  const demoRows = ['h4', '.direction-concept', '.direction-description dl > div:nth-child(2)', '.direction-protections', '.direction-media', '.direction-controls', '.direction-controls > small', '.direction-controls > .button', '.demo-direction-choice'];
  await aligned('Demo: long revision keeps fields, samples, buttons and selection aligned', demoRows);
  await run('document.querySelector(".direction-description details").open=true');
  await aligned('Demo: expanded design details keep all columns aligned', demoRows);
  await screenshot('demo-aligned');
  await run('window.qaReal(true)'); await waitFor('document.querySelectorAll(".cq-direction img").length===3');
  await aligned('Real task: mixed image ratios and wrapped budget labels align actions', ['h4','.direction-media','.direction-controls','.run-preview-button']);
  const heights = await run('[...document.querySelectorAll(".cq-direction img")].map(e=>e.getBoundingClientRect().height)');
  assert(Math.max(...heights) - Math.min(...heights) < 1, 'Real samples use equal preview frames');
  checks.push('Real samples use equal preview frames without cropping');
  await screenshot('real-aligned');
  for (const real of [false, true]) {
    await run(`window.qaReal(${real})`); await delay(100);
    win.setSize(660, 1000); await delay(100);
    assert(await run('getComputedStyle(document.querySelector(".direction-board")).gridTemplateColumns.split(" ").length===1'), 'One column on narrow screens');
    assert(await run('document.documentElement.scrollWidth<=window.innerWidth'), 'No horizontal overflow');
    assert(await run('[...document.querySelectorAll(".direction-board>article")].every((e,i,a)=>!i||e.getBoundingClientRect().top>=a[i-1].getBoundingClientRect().bottom)'), 'No overlapping direction cards');
    checks.push((real ? 'Real' : 'Demo') + ': narrow screens stack naturally without horizontal overflow');
    await screenshot(real ? 'real-narrow' : 'demo-narrow');
  }
  assert.equal(errors.length, 0, errors.join('\n'));
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, measurements, errors }, null, 2));
  console.log(JSON.stringify({ ok: true, checks }));
  clearTimeout(timer); win.destroy(); await server.close(); app.exit(0);
}).catch(async error => {
  console.error(error); await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: String(error), checks, measurements, errors }, null, 2));
  clearTimeout(timer); win?.destroy(); await server?.close(); app.exit(1);
});
