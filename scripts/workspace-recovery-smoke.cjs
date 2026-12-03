// Uses only the explicitly prepared disposable copy of the real backup.
// No credentials, folder grants or background service bridges are exposed.
const { app, BrowserWindow, protocol, session, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { createReadStream } = require('node:fs');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = process.env.TWIN_SMOKE_OUTPUT;
const mode = process.env.TWIN_WORKSPACE_PROBE_MODE || 'fixed';
const profile = path.join(os.tmpdir(), 'TwinStars-OOM-20261119-inspect-r1/profile');
app.setPath('userData', profile); app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
let win, timer, finishing = false, persistCalls = 0;
const samples = [], stages = [], migrated = new Set(), errors = [];
const save = () => fs.writeFile(path.join(output, 'measurements.json'), JSON.stringify({ mode, stages, samples, migrated: migrated.size, persistCalls, errors }, null, 2));
async function stage(name, data) { stages.push({ name, at: new Date().toISOString(), ...data }); await save(); }
async function finish(ok, error) { if (finishing) return; finishing = true; clearInterval(timer); if (error) errors.push(error); await save(); await fs.writeFile(path.join(output, 'result.json'), JSON.stringify({ runId: process.env.TWIN_SMOKE_RUN_ID, passed: ok, cases: stages, modelCalls: 0 })); app.exit(ok ? 0 : 1); }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  assert(output); await fs.access(path.join(profile, 'IndexedDB'));
  const images = require('../desktop/material-images.cjs').createMaterialImages(profile);
  const fixture = path.join(output, 'fixture'); await fs.mkdir(fixture);
  const preload = path.join(fixture, 'preload.cjs');
  await fs.writeFile(preload, `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{images:{persist:source=>ipcRenderer.invoke('probe:persist',source)}});`);
  ipcMain.handle('probe:persist', async (event, source) => {
    assert.equal(event.sender, win.webContents); assert.equal(event.senderFrame, win.webContents.mainFrame);
    try { persistCalls++; const saved = await images.persist(source); migrated.add(saved); return { source: saved }; } catch(error) { return { error: error.message }; }
  });
  await fs.writeFile(path.join(fixture, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Workspace recovery acceptance</title>');
  const { transformWithEsbuild } = await import('vite');
  for (const name of ['storage', 'workspaceCodec', 'workspaceHydration', 'latestWriter']) {
    const text = await fs.readFile(path.join(root, 'src', name + '.ts'), 'utf8');
    const js = await transformWithEsbuild(text, name + '.ts', { format: 'esm', target: 'es2022' });
    await fs.writeFile(path.join(fixture, name + '.js'), js.code.replace(/from "\.\/(latestWriter|workspaceCodec|workspaceHydration)"/g, 'from "./$1.js"'));
  }
  const { desktopHandler } = await import('../desktop/protocol.mjs');
  let pageRoot = fixture;
  protocol.handle('twin-stars', request => desktopHandler(pageRoot, { materialImage: images.response })(request));
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_r, cb) => cb({ cancel: true }));
  win = new BrowserWindow({ show: false, width: 1500, height: 1000, webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  timer = setInterval(() => { samples.push({ at: Date.now(), freeSystem: os.freemem(), processes: app.getAppMetrics().map(p => ({ pid: p.pid, type: p.type, memory: p.memory })) }); void save(); }, 1000);
  win.webContents.on('render-process-gone', (_event, details) => void finish(false, details));
  await win.loadURL('twin-stars://studio/');
  if (mode !== 'baseline') await win.webContents.executeJavaScript(`(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('twin-stars-studio',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});await new Promise((resolve,reject)=>{const tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),r=store.get('image-migration-backup');r.onsuccess=()=>{if(r.result)store.put(r.result.state,'state')};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()})()`);
  const metadata = `async function metadata(){const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('twin-stars-studio',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const record=await new Promise((resolve,reject)=>{const r=db.transaction('workspace').objectStore('workspace').get('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.close();return record}`;
  await stage('before', await win.webContents.executeJavaScript(`(async()=>{${metadata};const record=await metadata();return{projects:record.state.projects.length,heap:performance.memory.usedJSHeapSize,heapLimit:performance.memory.jsHeapSizeLimit}})()`));
  if (mode === 'baseline') {
    pageRoot = path.join(root, 'build-cache/material-memory-local-20261119-r1/build-source/dist');
    await win.loadURL('twin-stars://studio/');
    await wait(30000);
    await stage('baseline-app', await win.webContents.executeJavaScript(`({heap:performance.memory.usedJSHeapSize,sidebar:!!document.querySelector('.sidebar'),bodyLength:document.body.innerText.length})`));
  } else {
    await stage('migration-start');
    await stage('first-load', await win.webContents.executeJavaScript(`(async()=>{const m=await import('/storage.js');window.recovered=await m.loadWorkspace();const s=window.recovered;const seen=new WeakSet(),stack=[s];let local=0,inline=0;while(stack.length){const v=stack.pop();if(typeof v==='string'){if(v.startsWith('twin-stars://studio/material-images/'))local++;else if(v.startsWith('data:image/'))inline++;}else if(v&&typeof v==='object'&&!seen.has(v)){seen.add(v);stack.push(...Object.values(v));}}return{projects:s.projects.length,assets:s.projects.reduce((n,p)=>n+(p.assets?.length||0),0),local,inline,heap:performance.memory.usedJSHeapSize}})()`));
    let bytes = 0;
    for (const url of migrated) {
      const name = url.split('/').at(-1), h = crypto.createHash('sha256');
      for await (const chunk of createReadStream(path.join(profile, 'material-images', name))) { h.update(chunk); bytes += chunk.length; }
      assert.equal(h.digest('hex'), name.split('.')[0]);
    }
    await stage('original-files-verified', { files: migrated.size, bytes });
    // No saveWorkspace here: verify the original snapshot remains readable and
    // the second process can resume exclusively through committed sidecars.
    await win.loadURL('twin-stars://studio/'); const beforeReload = persistCalls;
    await stage('reload', await win.webContents.executeJavaScript(`(async()=>{const m=await import('/storage.js');window.recovered=await m.loadWorkspace();return{projects:recovered.projects.length,heap:performance.memory.usedJSHeapSize}})()`));
    assert.equal(persistCalls, beforeReload);
    const missing = await win.webContents.executeJavaScript(`recovered.projects.flatMap(p=>p.assets).find(a=>a.url?.startsWith('twin-stars://studio/material-images/')).url`);
    const missingPath = path.join(profile, 'material-images', missing.split('/').at(-1));
    assert.equal(path.dirname(missingPath), path.join(profile, 'material-images'));
    await fs.unlink(missingPath); // Disposable fixture only. The original IDB row must repair it.
    await win.loadURL('twin-stars://studio/');
    await win.webContents.executeJavaScript(`import('/storage.js').then(m=>m.loadWorkspace()).then(s=>{window.recovered=s;return s.projects.length})`);
    assert.equal(persistCalls, beforeReload + 1); await fs.access(missingPath);
    await stage('missing-cache-repaired', { persistCalls: persistCalls - beforeReload });
    if (process.env.TWIN_WORKSPACE_APP_DIST) {
      pageRoot = path.resolve(process.env.TWIN_WORKSPACE_APP_DIST);
      await win.loadURL('twin-stars://studio/'); await wait(15000);
      const ui = await win.webContents.executeJavaScript(`({heap:performance.memory.usedJSHeapSize,sidebar:!!document.querySelector('.sidebar'),bodyLength:document.body.innerText.length,saveOk:document.body.innerText.includes('已保存到本机'),loadFailed:document.body.innerText.includes('本地资料读取失败')})`);
      await stage('application-ui', ui); assert(ui.sidebar && !ui.loadFailed);
      await fs.writeFile(path.join(output, 'application.png'), (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript(`document.querySelector('.wb-project-gallery-toggle')?.click()`); await wait(5000);
      await stage('gallery-open', await win.webContents.executeJavaScript(`({heap:performance.memory.usedJSHeapSize,images:document.querySelectorAll('.wb-project-gallery img').length,decoded:document.querySelectorAll('.wb-project-gallery img').length>0&&[...document.querySelectorAll('.wb-project-gallery img')].every(i=>i.naturalWidth>0)})`));
      await win.webContents.executeJavaScript(`document.querySelector('.wb-project-gallery header button:last-child')?.click()`); await wait(10000);
      const material = await win.webContents.executeJavaScript(`({heap:performance.memory.usedJSHeapSize,open:!!document.querySelector('.project-materials-dialog'),images:document.querySelectorAll('.project-materials-grid img').length})`);
      await stage('materials-open', material);
      await fs.writeFile(path.join(output, 'materials.png'), (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript(`document.querySelector('.project-materials-header button')?.click();[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='无限画布')?.click()`); await wait(8000);
      const canvas = await win.webContents.executeJavaScript(`({heap:performance.memory.usedJSHeapSize,open:!!document.querySelector('.canvas-workspace')})`);
      await stage('canvas-open', canvas); assert(canvas.open); assert(canvas.heap < 1024*1024*1024);
      await fs.writeFile(path.join(output, 'canvas.png'), (await win.webContents.capturePage()).toPNG());
    }
  }
  await finish(true);
}).catch(error => void finish(false, String(error.stack || error)));
