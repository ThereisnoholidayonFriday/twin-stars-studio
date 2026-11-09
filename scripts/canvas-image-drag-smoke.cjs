// Real image import + native mouse interaction. Isolated profile; no user data or model calls.
const { app, BrowserWindow } = require('electron');
const path = require('node:path'), fs = require('node:fs/promises'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'canvas-image-drag-smoke');
const baseline = process.argv.includes('--baseline');
const phase = baseline ? 'before' : 'after';
app.setPath('userData', path.join(output, 'profile-' + phase + '-' + Date.now()));
let win, server;
const errors = [], report = { phase, baselineScope: 'image-surface interaction; thumbnail work may already be present', checks: [], measurements: [] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function wait(code) {
  for (let i = 0; i < 240; i++) { if (await run(code)) return; await delay(50); }
  throw new Error('Timed out: ' + code);
}
async function state() {
  await run(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  return run(`import('/src/storage.ts').then(m=>m.loadWorkspace()).then(s=>({viewport:s.projects[0].viewport,nodes:s.projects[0].nodes.map(n=>({id:n.id,position:n.position,selected:n.selected,width:n.data.width,height:n.data.height,kind:n.data.kind})),assets:s.projects[0].assets.map(a=>({id:a.id,width:a.width,height:a.height,bytes:a.url.length}))}))`);
}
async function click(selector) {
  const point = await run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.left+r.width*.25),y:Math.round(r.top+r.height*.4)}})()`);
  win.webContents.sendInputEvent({type:'mouseMove',...point});
  win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
  await delay(150);
}
async function drag(selector, dx = 120, dy = 55) {
  const info = await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),n=e.closest('.react-flow__node');return {id:n.dataset.id,x:Math.round(r.left+r.width*.25),y:Math.round(r.top+r.height*.4),nodrag:!!e.closest('.nodrag'),nativeDraggable:e.draggable}})()`);
  const before = (await state()).nodes.find(n => n.id === info.id);
  await run(`window.dragFrames=[];window.dragLongTasks=[];window.dragActive=true;window.dragLast=performance.now();window.dragObserver=new PerformanceObserver(l=>{if(window.dragActive)window.dragLongTasks.push(...l.getEntries().map(e=>e.duration))});window.dragObserver.observe({type:'longtask'});requestAnimationFrame(function tick(t){if(!window.dragActive)return;window.dragFrames.push(t-window.dragLast);window.dragLast=t;requestAnimationFrame(tick)});`);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: info.x, y: info.y });
  win.webContents.sendInputEvent({ type: 'mouseDown', x: info.x, y: info.y, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 30; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(info.x + dx*i/30), y: Math.round(info.y + dy*i/30), button: 'left', buttons: 1 });
    await delay(16);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: info.x + dx, y: info.y + dy, button: 'left', clickCount: 1 });
  await delay(160);
  const timing = await run(`(()=>{window.dragActive=false;window.dragObserver.disconnect();const a=window.dragFrames.slice(1).sort((a,b)=>a-b);return {frames:a.length,frameP95:a[Math.floor(a.length*.95)]||0,maxFrame:Math.max(0,...a),longTasks:window.dragLongTasks,sidebarOpened:!!document.querySelector('.canvas-node-sidebar')}})()`);
  const after = (await state()).nodes.find(n => n.id === info.id);
  return { ...info, dx: after.position.x-before.position.x, dy: after.position.y-before.position.y, ...timing };
}
const timer = setTimeout(() => { console.error('Canvas drag smoke timed out'); app.exit(1); }, 180000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const sharp = require('sharp');
  const crypto = require('node:crypto');
  for (const [i, width, height] of [[1,4096,4096],[2,6000,4000]]) {
    const file = path.join(output, 'large-' + i + '.jpg');
    try { await fs.access(file); } catch {
      await sharp(crypto.randomBytes(width*height*3), {raw:{width,height,channels:3}}).jpeg({quality:90}).toFile(file);
    }
  }
  const { createServer } = await import('vite');
  server = await createServer({ root, cacheDir:path.join(output,'vite-cache'), server:{host:'127.0.0.1',port:5231,strictPort:false,hmr:false,watch:null} });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({width:1600,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.on('console-message', event => { if(event.level==='error'&&!/WebSocket|vite.*connect|ResizeObserver loop/.test(event.message))errors.push(event.message); });
  await win.loadURL(origin + '/?qa=canvas-image-drag');
  await wait(`!!document.querySelector('.studio-shell')`);
  await run(`(async()=>{const {initialState,makeProject}=await import('/src/data.ts');const {normalizeProject}=await import('/src/projectCanvases.ts');const {saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('大图拖动验收','fine');p.id='drag-qa';p.autoRunPaused=true;p.nodes=[{id:'gen',type:'studio',position:{x:850,y:20},data:{kind:'generate',label:'生成图片',operation:'generate'}}];p.edges=[];p.viewport={x:30,y:60,zoom:.7};s.projects=[normalizeProject(p)];s.models=[];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=true;await saveWorkspace(s)})()`);
  await win.reload();
  await wait(`!!document.querySelector('.canvas-workspace')`);
  await run(`window.importLongTasks=[];window.importObserver=new PerformanceObserver(l=>window.importLongTasks.push(...l.getEntries().map(e=>e.duration)));window.importObserver.observe({type:'longtask'});`);
  const start = Date.now();
  await run(`(async()=>{const dt=new DataTransfer();for(let i=1;i<=2;i++){const blob=await fetch('/build-cache/canvas-image-drag-smoke/large-'+i+'.jpg').then(r=>r.blob());dt.items.add(new File([blob],'大图-'+i+'.jpg',{type:'image/jpeg'}))}document.querySelector('.canvas-workspace').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:700,clientY:350}))})()`);
  await wait(`document.querySelectorAll('.studio-picture img').length===2&&Array.from(document.querySelectorAll('.studio-picture img')).every(i=>i.complete&&i.naturalWidth>0)`);
  report.import = { elapsedMs: Date.now()-start, longTasks: await run(`window.importObserver.disconnect();window.importLongTasks`), state: await state() };
  assert.deepEqual(report.import.state.assets.map(a=>[a.width,a.height]), [[4096,4096],[6000,4000]]);
  console.log('Imported two original large images');
  // Use a reproducible connected layout, while retaining the actual imported assets and nodes.
  await run(`(async()=>{const {loadWorkspace,saveWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace(),p=s.projects[0],images=p.nodes.filter(n=>n.data.kind==='image');images.forEach((n,i)=>{n.position={x:30+i*440,y:120};n.selected=false});p.nodes=p.nodes.map(n=>({...n,selected:false}));p.edges=images.map(n=>({id:'link-'+n.id,source:n.id,target:'gen'}));p.viewport={x:30,y:60,zoom:.7};p.canvases[0]={...p.canvases[0],nodes:p.nodes,edges:p.edges,viewport:p.viewport};await saveWorkspace(s)})()`);
  await win.reload();await wait(`document.querySelectorAll('.studio-picture img').length===2&&Array.from(document.querySelectorAll('.studio-picture img')).every(i=>i.complete&&i.naturalWidth>0)`);
  await delay(500);
  report.previewSizes = await run(`Array.from(document.querySelectorAll('.studio-picture img,.sn-preview-images img')).map(i=>({width:i.naturalWidth,height:i.naturalHeight,sourceType:i.src.split(':')[0]}))`);
  const image = await drag('.studio-picture img');
  report.measurements.push({name:'image-surface-drag',...image});
  console.log('Image drag:',JSON.stringify(image));
  await run(`document.querySelector('[aria-label="返回画布"]')?.click()`);
  const generation = await drag('[data-id="gen"] .sn-heading', -80, 45);
  report.measurements.push({name:'generation-node-drag',...generation});
  await fs.writeFile(path.join(output, phase+'.png'),(await win.webContents.capturePage()).toPNG());
  if (baseline) assert.equal(image.dx,0,'baseline should reproduce blocked image dragging');
  else {
    assert(Math.abs(image.dx)>100&&Math.abs(image.dy)>40,'dragging the image surface must actually move the node');
    assert(!image.sidebarOpened,'drag must not open the image sidebar');
    assert(report.previewSizes.length>=4&&report.previewSizes.every(s=>s.width<=1280&&s.height<=1280),'all canvas references must use bounded thumbnails');
    assert(image.frames>15&&image.longTasks.length===0,'image dragging must not block the main thread');
    await click(`[data-id="${image.id}"] .image-result-preview`);
    await wait(`!!document.querySelector('.canvas-node-sidebar')`);
    await run(`document.querySelector('[aria-label="返回画布"]').click()`);
    await click('[aria-label="抓手工具"]');
    const viewportBefore=(await state()).viewport;
    const pan=await drag(`[data-id="${image.id}"] .image-result-preview img`,-70,-30);
    const viewportAfter=(await state()).viewport;
    report.measurements.push({name:'hand-tool-pan-over-image',...pan,viewportBefore,viewportAfter});
    assert.equal(pan.dx,0,'hand tool must not move the image node');
    assert(Math.abs(viewportAfter.x-viewportBefore.x)>50,'hand tool must pan even when started over an image');
    assert(!pan.sidebarOpened,'panning over an image must not trigger preview');
    report.checks.push('单击仍打开侧栏，拖动不会误开侧栏','抓手工具可以从图片表面平移画布');
  }
  assert(Math.abs(generation.dx)>60,'generation header drag still works');
  report.checks.push('原图尺寸保留','图片表面与生成节点的真实鼠标拖动','连接参考图预览与主线程长任务');
  assert.deepEqual(errors,[]);
  report.ok=true;
}).catch(error=>{report.ok=false;report.error=error.stack;console.error(error)}).finally(async()=>{
  clearTimeout(timer);report.errors=errors;
  await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,phase+'.json'),JSON.stringify(report,null,2));
  win?.destroy();await server?.close();app.exit(report.ok?0:1);
});
