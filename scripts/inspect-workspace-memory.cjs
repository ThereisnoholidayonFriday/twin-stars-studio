// Local diagnostic: opens only a disposable copy of the backed-up IndexedDB.
// Reports counts/memory only. No project text, credentials, networking or agents.
const { app, BrowserWindow, protocol, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache/workspace-memory-20261119');
const profile = path.join(os.tmpdir(), 'TwinStars-OOM-20261119-inspect-r1/profile');
const mode = process.env.TWIN_WORKSPACE_PROBE_MODE || (process.argv.includes('--hydrate') ? 'hydrate' : 'inspect');
app.setPath('userData', profile); app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
let win, timer, finishing = false; const samples = [], report = { mode, startedAt: new Date().toISOString(), stages: [] };
const save = () => fs.writeFile(path.join(output, mode + '.json'), JSON.stringify({ ...report, samples }, null, 2));
async function stage(name, data) { report.stages.push({ name, at: new Date().toISOString(), ...data }); await save(); console.log(JSON.stringify({ name, ...data })); }
async function finish(ok, error) { if (finishing) return; finishing = true; report.ok = ok; if (error) report.error = error; report.finishedAt = new Date().toISOString(); clearInterval(timer); await save(); if (process.env.TWIN_SMOKE_OUTPUT) await fs.writeFile(path.join(process.env.TWIN_SMOKE_OUTPUT, 'result.json'), JSON.stringify({ runId: process.env.TWIN_SMOKE_RUN_ID, passed: ok, cases: report.stages, modelCalls: 0 })); app.exit(ok ? 0 : 1); }
app.whenReady().then(async () => {
  assert(profile.includes('TwinStars-OOM-20261119-inspect-r1')); await fs.access(path.join(profile, 'IndexedDB')); await fs.mkdir(output, { recursive: true });
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_r, cb) => cb({ cancel: true }));
  protocol.handle('twin-stars', () => new Response('<!doctype html><meta charset="utf-8"><title>Isolated storage diagnostic</title>', { headers: { 'Content-Type': 'text/html' } }));
  win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  timer = setInterval(() => { samples.push({ at: Date.now(), freeSystem: os.freemem(), processes: app.getAppMetrics().map(p => ({ pid: p.pid, type: p.type, memory: p.memory })) }); if (samples.length > 600) samples.shift(); void save(); }, 1000);
  win.webContents.on('render-process-gone', (_e, d) => void finish(false, d));
  await win.loadURL('twin-stars://studio/');
  await stage('heap-limit', await win.webContents.executeJavaScript('({heapLimit:performance.memory.jsHeapSizeLimit,used:performance.memory.usedJSHeapSize})'));
  await stage('metadata', await win.webContents.executeJavaScript(`(async()=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('twin-stars-studio');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    window.probeDb=db;
    const state=await new Promise((resolve,reject)=>{const r=db.transaction('workspace').objectStore('workspace').get('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    window.probeRecord=state;
    const seen=new WeakSet(),ids=new Set(),stack=[state];let objects=0,strings=0,stringChars=0,maxString=0,inlineImages=0;
    while(stack.length){const o=stack.pop();if(typeof o==='string'){strings++;stringChars+=o.length;maxString=Math.max(maxString,o.length);if(o.startsWith('data:image/'))inlineImages++;continue}if(!o||typeof o!=='object'||seen.has(o))continue;seen.add(o);objects++;if(o.__twin_stars_storage__==='value')ids.add(o.id);for(const value of Object.values(o))stack.push(value)}
    window.probeIds=[...ids];return {storageFormat:state.storageFormat,projects:(state.state||state).projects?.length,refs:ids.size,objects,strings,stringChars,maxString,inlineImages,used:performance.memory.usedJSHeapSize};
  })()`));
  if (mode === 'inspect') {
    const stats = await win.webContents.executeJavaScript(`(async()=>{let chars=0,max=0,images=0,others=0;const types={};for(const id of window.probeIds){const value=await new Promise((resolve,reject)=>{const r=probeDb.transaction('workspace-values').objectStore('workspace-values').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});if(typeof value!=='string')throw Error('missing value');chars+=value.length;max=Math.max(max,value.length);if(value.startsWith('data:image/'))images++;else others++;const type=value.startsWith('data:')?value.slice(0,150).split(';')[0]:'text';const row=types[type]||={count:0,chars:0,max:0};row.count++;row.chars+=value.length;row.max=Math.max(row.max,value.length)}return {chars,max,images,others,types,used:performance.memory.usedJSHeapSize}})()`);
    await stage('sequential-values', stats);
  } else {
    await stage('begin-current-hydration');
    const stats = await win.webContents.executeJavaScript(`(async()=>{const values=window.probeValues=new Map();await new Promise((resolve,reject)=>{const tx=probeDb.transaction('workspace-values');for(const id of probeIds){const r=tx.objectStore('workspace-values').get(id);r.onsuccess=()=>values.set(id,r.result)}tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});return {retained:values.size,used:performance.memory.usedJSHeapSize}})()`);
    await stage('current-hydration-complete', stats);
  }
  await finish(true);
}).catch(error => void finish(false, String(error.message)));
setTimeout(() => void finish(false, 'diagnostic timeout'), 600000).unref();
