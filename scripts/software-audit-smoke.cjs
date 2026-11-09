// Audit observations, not a passing product acceptance suite. Synthetic data only.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/software-audit-20261109');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const evaluate = code => win.webContents.executeJavaScript(code);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(code) { for (let i = 0; i < 200; i++) { if (await evaluate(code)) return; await pause(50); } throw Error('Audit fixture timeout: ' + code); }
const timer = setTimeout(() => app.exit(1), 90000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import ProjectMaterials from '/src/components/ProjectMaterials.tsx';import {makeProject,initialState} from '/src/data.ts';
import {createProjectExport} from '/src/utils.ts';import {saveWorkspace} from '/src/storage.ts';
import '/src/styles.css';
const project={...makeProject('Synthetic audit','fine',false),documents:[{id:'doc',name:'manual.pdf',type:'application/pdf',size:100,status:'parsed',content:'Saved parsed text',storageKey:'original-binary'}],linkedFolders:[{id:'folder',name:'Synthetic folder',path:'D:/synthetic',category:'产品资料'}]};
window.exportObservation=()=>createProjectExport(project);
window.storageObservation=async()=>{const state={...initialState(),auditPayload:'x'.repeat(65536)};await saveWorkspace(state);delete state.auditPayload;await saveWorkspace(state);return new Promise((resolve,reject)=>{const request=indexedDB.open('twin-stars-studio-qa-software-audit',2);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('workspace-values');const count=tx.objectStore('workspace-values').count();count.onsuccess=()=>resolve(count.result);tx.oncomplete=()=>db.close()};request.onerror=()=>reject(request.error)})};
window.studioDesktop={services:{onEvent:()=>()=>{},call:()=>new Promise(resolve=>{window.releaseAuditRead=()=>resolve({ok:true,data:{status:'ready',files:[],warnings:[]}})})}};
function Fixture(){const [open,setOpen]=useState(true);window.auditClosed=!open;return open?<ProjectMaterials project={project} getProject={()=>project} onChange={()=>{}} onClose={()=>setOpen(false)} onReference={()=>{}} onCanvas={()=>{}} onEdit={()=>{}} onManageFolders={()=>{}}/>:<p>closed</p>};createRoot(document.getElementById('root')).render(<Fixture/>);
`);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, cacheDir: path.join(output, 'vite-cache'), plugins: [react(), { name: 'audit', configureServer(vite) { vite.middlewares.use('/audit', async (_req, res) => { res.setHeader('Content-Type', 'text/html');res.end(await vite.transformIndexHtml('/audit', '<!doctype html><html><meta charset="utf-8"><div id="root"></div><script type="module" src="/build-cache/software-audit-20261109/entry.tsx"></script></html>')); }); } }], optimizeDeps: { entries: ['build-cache/software-audit-20261109/entry.tsx'] }, server: { host: '127.0.0.1', port: 0, watch: null } });
  await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1366, height: 768, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) && !/^(data|blob):/.test(details.url) }));
  await win.loadURL(origin + '/audit?qa=software-audit');
  await wait(`!!window.releaseAuditRead && !!document.querySelector('dialog[open]')`);
  const closeDisabled = await evaluate(`document.querySelector('[aria-label="关闭项目素材"]').disabled`);
  win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await pause(150);
  const escapeBlocked = await evaluate(`!!document.querySelector('dialog[open]')`);
  const reactClosedAfterEscape = await evaluate('window.auditClosed');
  await fs.writeFile(path.join(output, 'loading-dialog.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate(`window.releaseAuditRead()`);
  await wait(`!document.querySelector('[aria-label="关闭项目素材"]').disabled`);
  const exported = await evaluate('window.exportObservation()');
  const parsedOriginalMissing = !exported.project.documents[0].storageKey && !exported.project.documents[0].sourceData;
  const missingAttachmentWarning = !exported.attachmentNotice;
  const retainedLargeValues = await evaluate('window.storageObservation()');
  const report = { completed: true, realModelCalls: 0, observations: { loadingDialog: { closeDisabled, escapeBlocked, reactClosedAfterEscape, recoversAfterResponse: true }, parsedDocumentExport: { parsedOriginalMissing, missingAttachmentWarning, textPreserved: exported.project.documents[0].content === 'Saved parsed text' }, removedLargePayload: { retainedLargeValues } }, scope: 'Isolated Electron, synthetic stalled local service, parsed PDF metadata and 64 KiB storage payload' };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));console.log(JSON.stringify(report));
  assert(closeDisabled && parsedOriginalMissing && missingAttachmentWarning && retainedLargeValues > 0, 'Known observations changed; review the audit report before publishing');
  clearTimeout(timer);await server.close();app.exit(0);
}).catch(async error => { console.error(error);await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'failure.txt'),error.stack);clearTimeout(timer);await server?.close();app.exit(1); });
