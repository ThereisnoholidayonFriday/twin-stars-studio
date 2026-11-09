// Real Workbench navigation and research inputs, with an isolated browser profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const referenceUploadOnly = process.argv.includes('--reference-upload-only');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache', referenceUploadOnly ? 'reference-upload-ui-smoke' : 'research-optional-ui-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
let win, server;
const errors = [], delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = source => win.webContents.executeJavaScript(source);
async function wait(source) {
  for (let n = 0; n < 300; n++) { if (await evaluate(source)) return; await delay(50); }
  throw new Error('UI timeout: ' + source);
}
const fixture = `import React, {useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import Workbench from '/src/components/Workbench.tsx';import {makeProject,initialState} from '/src/data.ts';
import {saveWorkspace,loadWorkspace} from '/src/storage.ts';import {ConfirmationProvider} from '/src/components/LifecycleControls.tsx';
import '/src/styles.css';import '/src/apple-ui.css';import '/src/components/DesignSetsPanel.css';
window.qaErrors=[];window.qaPatches=[];window.qaLoad=loadWorkspace;
const restored=await loadWorkspace();
const initial=restored?.projects[0]||{...makeProject('研究资料选填验收','fine',false),stage:'research',assets:[],documents:[],autoRunPaused:true};
if(${JSON.stringify(referenceUploadOnly)}&&!restored){initial.assets=Array.from({length:20},(_,index)=>({id:'reference-'+index,name:'参考图'+(index+1),url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGxoAAAAASUVORK5CYII=',width:1,height:1,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()}));initial.composerDraft=initial.assets.map(asset=>({type:'image',id:asset.id,label:asset.name,version:'1'}));initial.brandDocuments=[{id:'brand',name:'品牌规范.txt',content:'品牌规范原文',type:'text/plain',size:10,status:'parsed'}];initial.researchDocuments=[{id:'research',name:'研究参考.txt',content:'研究参考原文',type:'text/plain',size:10,status:'parsed'}];initial.messages.push({id:'edit-attachments',role:'user',text:'按品牌规范与研究参考分析',time:new Date().toISOString(),attachments:['品牌规范.txt','研究参考.txt'],assetIds:initial.assets.map(asset=>asset.id)});}
function Fixture(){const [project,setProject]=useState(initial);window.qaProject=project;
useEffect(()=>{window.qaSave=saveWorkspace({...initialState(),projects:[project],activeProjectId:project.id}).catch(error=>{window.qaErrors.push(error.message);throw error;});},[project]);
return <ConfirmationProvider><Workbench project={project} models={[]} personas={[]} onChange={patch=>{window.qaPatches.push(patch);setProject(previous=>({...previous,...patch}));}} onCanvas={()=>{}} onEdit={()=>{}} onAngle={()=>{}} onSettings={()=>{}} onNotify={text=>{window.qaNotice=text;}}/></ConfirmationProvider>}
createRoot(document.getElementById('root')).render(<Fixture/>);`;
const timer = setTimeout(() => { console.error('Research UI timed out'); app.exit(1); }, 120000);
async function clickButton(text, selector = 'button') {
  const found = await evaluate(`(() => {const button=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!button||button.disabled)return false;button.scrollIntoView({block:'center'});button.click();return true;})()`);
  assert(found, 'Missing or disabled button: ' + text);
}
async function capture(name, selector) {
  if (selector) await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'end'})`);
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await delay(100);
  await fs.writeFile(path.join(output, name), (await win.webContents.capturePage()).toPNG());
}
async function openWorkspace() {
  await wait(`!!document.querySelector('button[aria-label="项目总管"]')`);
  await evaluate(`document.querySelector('button[aria-label="项目总管"]').click()`);
  await wait(`!!document.querySelector('.coordinator-tabs')`);
  await clickButton('资料与制作', '.coordinator-tabs button');
  await wait(`!!document.querySelector('.coordinator-dialog-workspace .wb-stages')`);
}
async function openResearch() {
  await evaluate(`[...document.querySelectorAll('.wb-stages button')].find(b=>b.textContent.includes('研究与洞察')).click()`);
  await wait(`!!document.querySelector('input[aria-label="参考网页链接 1"]')`);
}
async function fill(label, value) {
  await evaluate(`(() => {const input=document.querySelector('input[aria-label='+JSON.stringify(${JSON.stringify(label)})+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'fixture.tsx'), fixture);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, plugins: [react(), { name: 'research-fixture', configureServer(vite) {
    vite.middlewares.use('/research-ui', async (_request, response) => {
      response.setHeader('Content-Type', 'text/html');
      response.end(await vite.transformIndexHtml('/research-ui', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><style>html,body,#root{height:100%;margin:0}</style><script type="module" src="/build-cache/' + path.basename(output) + '/fixture.tsx"></script></html>'));
    });
  }}], cacheDir: path.join(output, 'vite-cache'), optimizeDeps: { entries: ['build-cache/' + path.basename(output) + '/fixture.tsx'] }, server: { host: '127.0.0.1', port: 0, watch: null } });
  await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1440, height: 1100, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) }));
  win.webContents.on('console-message', event => { if (event.level === 'error' && !/WebSocket|vite.*connect|ERR_BLOCKED_BY_CLIENT/.test(event.message)) errors.push(event.message); });
  const url = origin + '/research-ui?qa=research-optional';
  await win.loadURL(url);
  if (referenceUploadOnly) {
    await wait(`document.querySelectorAll('.wb-reference-thumbnail').length===20`);
    const before = await evaluate(`window.qaProject.composerDraft.filter(part=>part.type==='image').map(part=>part.id)`);
    await evaluate(`(() => {const transfer=new DataTransfer();transfer.items.add(new File(['新补充文案，不得移除原有参考图。'],'补充说明.txt',{type:'text/plain'}));const input=document.querySelector('.wb-conversation > input[type="file"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(`window.qaProject.documents.some(document=>document.name==='补充说明.txt') && document.body.innerText.includes('已保存 1 份原文件')`);
    await evaluate('window.qaSave');
    const after = await evaluate(`window.qaProject.composerDraft.filter(part=>part.type==='image').map(part=>part.id)`);
    assert.deepEqual(after, before, 'Uploading only a text document must preserve every selected image');
    assert.equal(await evaluate(`document.querySelectorAll('.wb-reference-thumbnail').length`), 20);
    assert.equal(await evaluate(`!![...document.querySelectorAll('.wb-material-references label')].find(label=>label.textContent.includes('补充说明.txt'))?.querySelector('input')?.checked`), true);
    await evaluate(`(() => {const bytes=Uint8Array.from(atob(window.qaProject.assets[0].url.split(',')[1]),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'补充产品图.png',{type:'image/png'}));const input=document.querySelector('.wb-conversation > input[type="file"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(`document.querySelectorAll('.wb-reference-thumbnail').length===21 && window.qaProject.assets.some(asset=>asset.name==='补充产品图.png')`);
    const appended = await evaluate(`window.qaProject.composerDraft.filter(part=>part.type==='image').map(part=>part.id)`);
    assert.deepEqual(appended.slice(0,20), before);
    assert.equal(appended.length,21);
    await capture('text-and-png-upload-preserves-images.png', '.wb-composer');
    await evaluate(`document.querySelector('button[aria-label="编辑消息"]').click()`);
    await wait(`['品牌规范.txt','研究参考.txt'].every(name=>[...document.querySelectorAll('.wb-material-references label')].some(label=>label.textContent.includes(name)&&label.querySelector('input')?.checked))`);
    assert.deepEqual(errors, []);
    await capture('edited-message-retains-brand-research.png', '.wb-composer');
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, realApiCalls: 0, beforeImageIds: before, afterImageIds: after, appendedImageCount: appended.length, checks: ['20 existing image references survive actual composer text upload', 'uploaded text becomes a selected document', 'original image IDs and order remain unchanged', 'new PNG appends as image 21 without dropping references', 'editing an existing message restores brand and research document references'], errors }, null, 2));
    clearTimeout(timer); await server.close(); app.exit(0); return;
  }
  await openWorkspace();
  await wait(`document.body.innerText.includes('竞品链接与参考资料均为选填')`);
  assert.equal(await evaluate(`window.qaProject.competitorLinks?.length||0`), 0);
  assert.equal(await evaluate(`window.qaProject.researchDocuments?.length||0`), 0);
  await capture('empty-research.png', '.wb-bottom-action');
  await clickButton('继续到视觉方向');
  await wait(`window.qaProject.stage==='directions' && document.querySelector('.wb-stages button.active')?.innerText.includes('视觉方向')`);
  await evaluate('window.qaSave');
  assert.equal(await evaluate('(async()=> (await window.qaLoad()).projects[0].stage)()'), 'directions');
  assert.equal(await evaluate(`!!document.querySelector('dialog[open]')`), false);
  await capture('empty-continued.png');
  await openResearch();
  await clickButton('添加链接', '.ds-research-card button');
  await fill('竞品店铺链接 1', 'https://example.com/competitor');
  await fill('参考网页链接 1', 'https://example.com/reference');
  await evaluate(`(() => {const transfer=new DataTransfer();transfer.items.add(new File(['参考资料原文，保留款式与色彩。'],'参考说明.txt',{type:'text/plain'}));const input=document.querySelector('.coordinator-workspace input[aria-label="添加本地资料文件"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(`window.qaProject.researchDocuments?.some(d=>d.name==='参考说明.txt' && d.storageKey)`);
  await wait(`window.qaProject.competitorLinks?.[0]==='https://example.com/competitor' && window.qaProject.referenceLinks?.[0]==='https://example.com/reference'`);
  await capture('filled-research.png', '.wb-bottom-action');
  await clickButton('继续到视觉方向');
  await wait(`window.qaProject.stage==='directions'`);
  await evaluate('window.qaSave');
  const stored = await evaluate('(async()=> (await window.qaLoad()).projects[0])()');
  assert.deepEqual(stored.competitorLinks, ['https://example.com/competitor']);
  assert.deepEqual(stored.referenceLinks, ['https://example.com/reference']);
  assert(stored.researchDocuments.some(d => d.name === '参考说明.txt' && d.storageKey));
  await win.loadURL(url);
  await openWorkspace();
  await wait(`document.querySelector('.wb-stages button.active')?.innerText.includes('视觉方向')`);
  await openResearch();
  assert.equal(await evaluate(`document.querySelector('input[aria-label="竞品店铺链接 1"]').value`), 'https://example.com/competitor');
  assert.equal(await evaluate(`document.querySelector('input[aria-label="参考网页链接 1"]').value`), 'https://example.com/reference');
  await wait(`document.body.innerText.includes('参考说明.txt')`);
  assert.equal(await evaluate(`!!window.studioDesktop`), false);
  assert.deepEqual(await evaluate('window.qaErrors'), []);
  assert.deepEqual(errors, []);
  await capture('restored-research.png', '.wb-bottom-action');
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, realApiCalls: 0, checks: ['real Workbench research page opens', 'empty research continues to directions without confirmation', 'stage persists through actual workspace storage', 'competitor and reference inputs update through DOM events', 'reference file imports into isolated browser library', 'continue retains links and reference attachment', 'browser reload restores stage and entered research materials'], errors }, null, 2));
  clearTimeout(timer); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'failure.txt'), error.stack); if(win) await fs.writeFile(path.join(output,'failure.png'),(await win.webContents.capturePage()).toPNG()); clearTimeout(timer); await server?.close(); app.exit(1); });
