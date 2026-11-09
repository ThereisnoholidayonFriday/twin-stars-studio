// Actual asset/material React components, synthetic images and isolated Electron state.
// Run: node node_modules/electron/cli.js scripts/asset-modules-smoke.cjs
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/asset-modules-smoke');
const origin = 'http://127.0.0.1:5231';
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let server, win, exitCode = 0;
const checks = [], errors = [], blockedRequests = [];
const timer = setTimeout(() => { console.error('Asset UI timeout'); app.exit(1); }, 120000);
const run = code => win.webContents.executeJavaScript(code);
async function waitFor(code) {
  for (let i = 0; i < 150; i++) { if (await run(`Boolean(${code})`)) return; await delay(100); }
  throw Error('UI timeout: ' + code);
}
async function check(name, code) { assert(await run(code), name); checks.push(name); }
async function click(text, scope = 'document') {
  await run(`(()=>{const e=[...${scope}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)throw Error('Missing or disabled button: '+${JSON.stringify(text)});e.click();})()`);
  await delay(120);
}
async function field(selector, value) {
  await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing field');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await delay(120);
}
async function select(index, value) {
  await run(`(()=>{const e=document.querySelectorAll('.asset-collection-dialog select')[${index}];if(!e)throw Error('Missing select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await delay(120);
}
async function shot(name) {
  await fs.writeFile(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
}
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import AssetFolderPicker from'/src/components/AssetFolderPicker';import ProjectMaterials from'/src/components/ProjectMaterials';import AssetCollectionDialog from'/src/components/AssetCollectionDialog';import{ConfirmationProvider}from'/src/components/LifecycleControls';
import{makeProject,initialState}from'/src/data';import{callAssetFolder}from'/src/assetFolderIntegration';import{saveSharedAssetVersion,updateAssetFolder,manageSharedAsset,unlinkAssetFolder}from'/src/assetLibrary';import'/src/styles.css';import'/src/chatstars.css';
const stamp=new Date().toISOString();
function picture(color){const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const c=canvas.getContext('2d');c.fillStyle=color;c.fillRect(0,0,320,240);c.fillStyle='#fff';c.font='24px sans-serif';c.fillText('Isolated UI fixture',28,125);return canvas.toDataURL('image/png');}
const image=(id,name,color)=>({id,name,url:picture(color),width:320,height:240,version:1,status:'source',origin:'import',createdAt:stamp});
const project=makeProject('资产与素材独立验收','fine');project.id='asset-qa';project.kind='decision';project.assets=[image('own-a','待收藏图片 A','#176b8f'),image('own-b','待收藏图片 B','#997446')];project.nodes=[];project.edges=[];project.messages=[];project.documents=[];
const initial={...initialState(),projects:[project],activeProjectId:project.id,models:[],assetCategories:[{id:'source-cat',name:'公共参考'},{id:'collect-cat',name:'产品摄影'}],assetFolders:[{id:'source-folder',name:'固定引用文件夹',categoryId:'source-cat'},{id:'collect-folder',name:'精选产品图',categoryId:'collect-cat'}],sharedAssets:[{...image('shared-v1','公共图片 v1','#4c6388'),folderId:'source-folder',categoryId:'source-cat'}]};
window.qaCalls=[];window.qaNotices=[];
function App(){const[state,setState]=useState(initial),[picker,setPicker]=useState(false),[materials,setMaterials]=useState(false),[collect,setCollect]=useState(null);const p=state.projects[0];window.qaState=state;const notify=text=>window.qaNotices.push(text);const patch=x=>setState(current=>({...current,projects:current.projects.map(item=>item.id===p.id?{...item,...x}:item)}));
function useFolder(folderId){const result=callAssetFolder(state,folderId,{projectId:p.id,mode:'workbench'});window.qaCalls.push(result.assets.map(asset=>asset.id));setState(result.state);}
function addVersion(){setState(current=>{let next=saveSharedAssetVersion(current,'shared-v1',{...image('shared-v2','公共图片 v2','#687f3c')});next=manageSharedAsset(next,'shared-v1','archive');return{...next,sharedAssets:[...next.sharedAssets,{...image('shared-added','公共新增图片','#905174'),folderId:'source-folder',categoryId:'source-cat'}]};});}
return <ConfirmationProvider><main style={{padding:24}}><h1>资产与素材真实组件验收</h1><p>隔离数据 · 无网络 · 无模型调用</p><nav style={{display:'flex',gap:12}}><button onClick={()=>setPicker(true)}>打开资产文件夹</button><button onClick={addVersion} disabled={state.sharedAssets.some(a=>a.id==='shared-v2')}>模拟公共新版本</button><button onClick={()=>setMaterials(true)}>打开项目素材</button></nav><p>项目图片 {p.assets.length} 张 · 公共图片 {state.sharedAssets.length} 张 · 固定快照 {p.assetFolderReferences?.length||0} 份</p>
{picker&&<AssetFolderPicker state={state} projectId={p.id} onUse={useFolder} onUnlink={id=>setState(current=>unlinkAssetFolder(current,id,p.id))} onUpdateVersion={id=>setState(current=>updateAssetFolder(current,id,p.id))} onClose={()=>setPicker(false)}/>}
{materials&&<ProjectMaterials project={p} getProject={()=>p} onChange={patch} onClose={()=>setMaterials(false)} onReference={()=>{}} onCanvas={()=>{}} onEdit={()=>{}} onManageFolders={()=>{}} onCollect={assets=>{setMaterials(false);setCollect(assets.map(asset=>asset.id));}}/>}
{collect&&<AssetCollectionDialog state={state} projectId={p.id} assetIds={collect} onUpdate={setState} onNotify={notify} onClose={()=>setCollect(null)}/>}</main></ConfirmationProvider>};createRoot(document.getElementById('root')).render(<App/>);
`);
  const { createServer } = await import('vite');
  server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5231, strictPort: true } });
  await server.listen();
  session.defaultSession.webRequest.onBeforeRequest((request, callback) => {
    const network = /^(https?|wss?):/.test(request.url);
    const allowed = request.url.startsWith(origin + '/') || request.url.startsWith('ws://127.0.0.1:5231/');
    if (network && !allowed) blockedRequests.push(request.url);
    callback({ cancel: network && !allowed });
  });
  win = new BrowserWindow({ show: false, width: 1440, height: 1080, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  await win.loadURL(origin + '/build-cache/asset-modules-smoke/index.html');
  await waitFor('window.qaState');
  await click('打开资产文件夹');
  await waitFor('document.querySelector(".asset-folder-picker[open]")');
  await field('[aria-label="搜索资产文件夹"]', '固定引用文件夹');
  await click('关联并调用', 'document.querySelector(".asset-folder-picker")');
  await check('First folder call creates one pinned copy and snapshot', `window.qaState.projects[0].assets.length===3&&window.qaState.projects[0].assetFolderReferences.length===1&&window.qaState.projects[0].assetFolderReferences[0].members[0].sharedAssetId==='shared-v1'`);
  await run('window.qaOldCopy=window.qaCalls[0][0];window.qaFirstSnapshot=JSON.stringify(window.qaState.projects[0].assetFolderReferences[0])');
  await click('打开资产文件夹');
  await field('[aria-label="搜索资产文件夹"]', '固定引用文件夹');
  await click('调用文件夹', 'document.querySelector(".asset-folder-picker")');
  await check('Repeat call reuses the exact copy and does not create a snapshot', `window.qaState.projects[0].assets.length===3&&window.qaState.projects[0].assetFolderReferences.length===1&&window.qaCalls[1][0]===window.qaOldCopy`);
  await click('模拟公共新版本');
  await click('打开资产文件夹');
  await field('[aria-label="搜索资产文件夹"]', '固定引用文件夹');
  await check('New source version explains added and updated members before adoption', `document.querySelector('.asset-folder-version').innerText.includes('新增 1 · 更新 1')&&window.qaState.projects[0].assetFolderReferences.length===1&&window.qaState.projects[0].assets.length===3`);
  await run(`document.querySelector('.asset-folder-version details summary').click()`);
  await check('Impact preview exposes actual filenames and old-reference retention', `document.querySelector('.asset-folder-version').innerText.includes('公共图片 v2')&&document.querySelector('.asset-folder-version').innerText.includes('公共新增图片')&&document.querySelector('.asset-folder-version').innerText.includes('历史快照保留')`);
  await shot('01-folder-update-impact');
  await click('调用文件夹', 'document.querySelector(".asset-folder-picker")');
  await check('Calling without adopting still uses old version even after source archival', `window.qaCalls[2].length===1&&window.qaCalls[2][0]===window.qaOldCopy&&window.qaState.projects[0].assets.length===3`);
  await click('打开资产文件夹');
  await field('[aria-label="搜索资产文件夹"]', '固定引用文件夹');
  await run(`document.querySelector('.asset-folder-version details summary').click()`);
  await click('确认采用当前 2 张的新版本', 'document.querySelector(".asset-folder-picker")');
  await check('Explicit adoption retains old copy and exact old snapshot', `window.qaState.projects[0].assets.length===5&&window.qaState.projects[0].assets.some(a=>a.id===window.qaOldCopy)&&window.qaState.projects[0].assetFolderReferences.length===2&&JSON.stringify(window.qaState.projects[0].assetFolderReferences[0])===window.qaFirstSnapshot`);
  await check('New snapshot records current source versions', `window.qaState.projects[0].assetFolderReferences[1].members.some(m=>m.sharedAssetId==='shared-v2'&&m.version===2)&&window.qaState.projects[0].assetFolderReferences[1].members.some(m=>m.sharedAssetId==='shared-added')`);
  await shot('02-folder-version-adopted');
  await click('调用文件夹', 'document.querySelector(".asset-folder-picker")');
  await check('Future calls use new snapshot without duplicating its copies', `window.qaCalls[3].length===2&&!window.qaCalls[3].includes(window.qaOldCopy)&&window.qaState.projects[0].assets.length===5`);
  await click('打开项目素材');
  await waitFor('document.querySelector(".project-materials-dialog[open]")');
  await field('[aria-label="搜索项目素材"]', '待收藏');
  await waitFor(`document.querySelectorAll('.project-materials-grid article').length===2`);
  await click('选择当前结果', 'document.querySelector(".project-materials-dialog")');
  await check('Material filter selection contains exactly the two owned images', `document.querySelector('.project-materials-footer').innerText.includes('已选 2 张图片')`);
  await shot('03-material-batch-selection');
  await click('收藏所选图片', 'document.querySelector(".project-materials-dialog")');
  await waitFor('document.querySelector(".asset-collection-dialog[open]")');
  await select(0, 'collect-cat');
  await select(1, 'collect-folder');
  await field('.asset-collection-dialog input', '主图，白色，主图');
  await check('Collection form preserves chosen destination and selected count', `document.querySelectorAll('.asset-collection-dialog select')[0].value==='collect-cat'&&document.querySelectorAll('.asset-collection-dialog select')[1].value==='collect-folder'&&document.querySelector('.asset-collection-dialog').innerText.includes('已选 2 张图片')`);
  await shot('04-collection-destination');
  await click('确认收藏 2 张', 'document.querySelector(".asset-collection-dialog")');
  await check('Collection writes two real shared records with category, folder, deduplicated tags and source IDs', `(()=>{const entries=window.qaState.sharedAssets.filter(a=>a.sourceProjectId==='asset-qa');return entries.length===2&&entries.every(a=>a.folderId==='collect-folder'&&a.categoryId==='collect-cat'&&JSON.stringify(a.tags)===JSON.stringify(['主图','白色']))&&entries.map(a=>a.sourceAssetId).sort().join('|')==='own-a|own-b'})()`);
  await check('Collection preserves all project originals and pinned references', `window.qaState.projects[0].assets.length===5&&window.qaState.projects[0].assetFolderReferences.length===2&&window.qaState.sharedAssets.find(a=>a.id==='shared-v1').folderId==='source-folder'`);
  await click('打开项目素材');
  await waitFor('document.querySelector(".project-materials-dialog[open]")');
  await check('Reopening materials restores filter and selection', `document.querySelector('[aria-label="搜索项目素材"]').value==='待收藏'&&document.querySelector('.project-materials-footer').innerText.includes('已选 2 张图片')`);
  await click('收藏所选图片', 'document.querySelector(".project-materials-dialog")');
  await select(0, 'collect-cat'); await select(1, 'collect-folder');
  await field('.asset-collection-dialog input', '复用');
  await click('确认收藏 2 张', 'document.querySelector(".asset-collection-dialog")');
  await check('Repeating collection preserves existing tags and adds tags without duplicate shared records', `(()=>{const entries=window.qaState.sharedAssets.filter(a=>a.sourceProjectId==='asset-qa');return entries.length===2&&entries.every(a=>JSON.stringify(a.tags)===JSON.stringify(['主图','白色','复用']))})()`);
  assert.equal(errors.filter(message => !message.includes('favicon')).length, 0, errors.join('\n'));
  assert.equal(blockedRequests.length, 0, 'Components unexpectedly attempted external network requests');
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ checks, errors, blockedRequests, scope: 'Actual React components and real state helpers, isolated synthetic data, no external network or model calls' }, null, 2));
  console.log(JSON.stringify({ passed: checks.length, output }));
}).catch(async error => {
  console.error('FAILED', error); console.error(errors);
  if (win) { console.error((await run('document.body.innerText')).slice(0, 5000)); await shot('failure'); }
  exitCode = 1;
}).finally(async () => { clearTimeout(timer); await server?.close(); win?.destroy(); app.exit(exitCode); });
