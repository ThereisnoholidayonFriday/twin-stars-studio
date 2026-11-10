// Inspect a copied IndexedDB with a hidden renderer. Never open the live profile,
// load credentials, invoke desktop services, or allow requests to model providers.
const { app, BrowserWindow, protocol, session } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const label = process.argv.find(arg => arg.startsWith('--label='))?.slice(8) || 'before';
const projectName = process.argv.find(arg => arg.startsWith('--project='))?.slice(10);
if (!/^[\w-]+$/.test(label)) throw Error('Invalid label');
const output = path.join(root, 'build-cache', 'canvas-idle-20261110', label);
const profile = path.join(output, 'profile');
const source = process.env.APPDATA && path.join(process.env.APPDATA, 'Twin Stars Studio', 'IndexedDB');
const dist = process.argv.includes('--installed') ? 'E:/Twin Stars studio/resources/app.asar/dist' : path.join(root, 'dist');
app.setPath('userData', profile);
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
let win;
const report = { ok: false, installedProfileOpened: false, copiedOnlyIndexedDB: true, externalRequestsBlocked: 0, errors: [] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function save() { await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); }
async function stage(value) { report.stage=value; console.log(value); await save(); }
const timeout = setTimeout(async () => { report.error = 'Timed out'; await save(); app.exit(1); }, 180000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await stage('copy-database');
  await fs.cp(source, path.join(profile, 'IndexedDB'), { recursive: true, force: false, errorOnExist: true, filter: file => path.basename(file) !== 'LOCK' });
  await stage('load-protocol');
  const { desktopHandler } = await import(pathToFileURL(path.join(root, 'desktop/protocol.mjs')).href);
  const handler=desktopHandler(dist, { callModel: async () => ({error:'Offline diagnostic'}), callHermes: async () => ({error:'Offline diagnostic'}) });
  protocol.handle('twin-stars', request => request.url.endsWith('/__diagnostic__.html') ? new Response('<html><body>Offline diagnostic</body></html>', {headers:{'Content-Type':'text/html'}}) : handler(request));
  session.defaultSession.webRequest.onBeforeRequest((request, done) => {
    const blocked = /^https?:/.test(request.url) || request.url.includes('/api/');
    if (blocked) report.externalRequestsBlocked++;
    done({ cancel: blocked });
  });
  win = new BrowserWindow({ width: 1920, height: 1080, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.on('render-process-gone', (_event, detail) => { report.rendererGone=detail; console.log('renderer-gone',detail.reason); });
  win.webContents.on('console-message', event => { if (event.level === 'error') report.errors.push(event.message.slice(0, 180).replace(/data:[^\s]+/g, '[image]')); });
  await win.loadURL('twin-stars://studio/__diagnostic__.html');
  await win.webContents.debugger.attach('1.3');
  await stage('debugger-attached');
  await win.webContents.debugger.sendCommand('Page.enable');
  await win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.idleProbe = { writes: [], longTasks: [], frames: [], mutations: 0 };
    const probe = window.idleProbe;
    new PerformanceObserver(list => probe.longTasks.push(...list.getEntries().map(e => ({start:e.startTime,duration:e.duration})))).observe({type:'longtask'});
    let last=performance.now();requestAnimationFrame(function tick(now){probe.frames.push(now-last);last=now;requestAnimationFrame(tick)});
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){const start=performance.now();const result=original.apply(this,arguments);probe.writes.push({store:this.name,start,duration:performance.now()-start});return result};
    new MutationObserver(entries=>probe.mutations+=entries.length).observe(document,{subtree:true,childList:true,attributes:true,characterData:true});
  ` });
  // Modify only the copied metadata to open the user's active canvas; no content is logged.
  await stage('read-copied-metadata');
  const stats = await run(`(async()=>{
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('twin-stars-studio');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
    return new Promise((resolve,reject)=>{const t=db.transaction('workspace','readwrite'),s=t.objectStore('workspace'),r=s.get('state');let result;
      r.onsuccess=()=>{const record=r.result,state=record?.storageFormat===2?record.state:record;if(!state?.projects?.length)throw Error('No copied projects');
        const requested=${JSON.stringify(projectName || '')};
        const p=requested?state.projects.filter(p=>p.name===requested&&!p.deletedAt&&!p.archivedAt).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''))[0]:state.projects.find(p=>p.id===state.activeProjectId)||state.projects[0];
        if(!p){reject(Error('Requested project not found in copied database'));return;}
        const c=p.canvases?.find(c=>c.id===p.activeCanvasId)||p.canvases?.[0];
        result={projects:state.projects.length,assets:p.assets?.length,nodes:(c?.nodes||p.nodes||[]).length,undo:c?.canvasUndo?.undo?.length||0,images:(c?.nodes||p.nodes||[]).filter(n=>n.data?.url).length};
        state.view='canvas';state.activeMode='canvas';state.activeProjectId=p.id;for(const item of state.projects){item.autoRunPaused=true;if(item.maxWorkflow)item.maxWorkflow.enabled=false;}s.put(record,'state');};
      t.oncomplete=()=>{db.close();resolve(result)};t.onabort=t.onerror=()=>{db.close();reject(t.error)};
    });
  })()`);
  report.workspaceCounts = stats;
  await stage('load-canvas');
  await win.webContents.debugger.sendCommand('Profiler.enable');
  await win.webContents.debugger.sendCommand('Profiler.start');
  await win.loadURL('twin-stars://studio/');
  for (let i = 0; i < 300; i++) { if (await run(`!!document.querySelector('.canvas-workspace')`)) break; await delay(100); }
  report.canvasLoaded = await run(`!!document.querySelector('.canvas-workspace')`);
  await stage('sample-idle');
  await delay(20000);
  report.measurements = await run(`(()=>{const p=window.idleProbe,f=p.frames.slice().sort((a,b)=>a-b);return {elapsed:performance.now(),mutations:p.mutations,writes:p.writes,longTasks:p.longTasks,frameP95:f[Math.floor(f.length*.95)],maxFrame:Math.max(...f),images:Array.from(document.images).map(i=>({width:i.naturalWidth,height:i.naturalHeight,loaded:i.complete})),nodes:document.querySelectorAll('.react-flow__node').length}})()`);
  if (process.argv.includes('--drag')) {
    await stage('repeated-drag');
    await run(`window.idleProbe.longTasks=[];window.idleProbe.frames=[];window.idleProbe.writes=[]`);
    report.drags=[];
    for(let index=0;index<12;index++) {
      const target=await run(`(()=>{const e=document.querySelector('.studio-picture .image-result-preview'),r=e?.getBoundingClientRect(),n=e?.closest('.react-flow__node');return r&&{x:Math.round(r.x+r.width*.3),y:Math.round(r.y+r.height*.3),transform:n.style.transform}})()`);
      if(!target) throw Error('No visible image to drag');
      const dx=index%2?-60:60;
      win.webContents.sendInputEvent({type:'mouseMove',x:target.x,y:target.y});
      win.webContents.sendInputEvent({type:'mouseDown',x:target.x,y:target.y,button:'left',clickCount:1});
      for(let step=1;step<=12;step++){win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(target.x+dx*step/12),y:target.y,button:'left',buttons:1});await delay(16);}
      win.webContents.sendInputEvent({type:'mouseUp',x:target.x+dx,y:target.y,button:'left',clickCount:1});
      await delay(250);
      const after=await run(`document.querySelector('.studio-picture .image-result-preview')?.closest('.react-flow__node').style.transform`);
      report.drags.push({moved:after!==target.transform});
    }
    report.dragMeasurements=await run(`(()=>{const p=window.idleProbe,f=p.frames.slice().sort((a,b)=>a-b);return{longTasks:p.longTasks,writes:p.writes,frameP95:f[Math.floor(f.length*.95)],maxFrame:Math.max(...f)}})()`);
    if(report.drags.some(d=>!d.moved))throw Error('Image did not move during drag');
  }
  const { profile: cpu } = await win.webContents.debugger.sendCommand('Profiler.stop');
  const hit = new Map();
  for (let i=0;i<(cpu.samples||[]).length;i++) hit.set(cpu.samples[i],(hit.get(cpu.samples[i])||0)+(cpu.timeDeltas[i]||0));
  report.hotFunctions = cpu.nodes.filter(n=>hit.has(n.id)).map(n=>({name:n.callFrame.functionName,url:n.callFrame.url.split('?')[0],line:n.callFrame.lineNumber,ms:Math.round(hit.get(n.id)/1000)})).sort((a,b)=>b.ms-a.ms).slice(0,25);
  report.ok = report.canvasLoaded;
  await save();console.log(JSON.stringify(report));clearTimeout(timeout);win.destroy();app.exit(report.ok?0:1);
}).catch(async error=>{report.error=error.message;await fs.mkdir(output,{recursive:true});await save();console.error(error.message);clearTimeout(timeout);win?.destroy();app.exit(1)});
