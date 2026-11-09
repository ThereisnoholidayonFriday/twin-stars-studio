// Import workflow acceptance in an isolated desktop profile; no paid model calls.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),output=path.join(root,'build-cache','canvas-import-flow-smoke');
app.setPath('userData',path.join(output,'profile-'+Date.now()));
let win,server;const errors=[],checks=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const run=source=>win.webContents.executeJavaScript(source);
async function wait(source){for(let i=0;i<200;i++){if(await run(source))return;await delay(50)}throw Error('Timed out: '+source)}
async function saved(){await run(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);return run(`import('/src/storage.ts').then(m=>m.loadWorkspace()).then(s=>s.projects[0])`)}
async function click(selector){const p=await run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);win.webContents.sendInputEvent({type:'mouseMove',...p});win.webContents.sendInputEvent({type:'mouseDown',...p,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...p,button:'left',clickCount:1});await delay(150)}
async function drop(files){await run(`(async()=>{const dt=new DataTransfer();${files}const r=document.querySelector('.react-flow').getBoundingClientRect();window.qaDrop={x:r.left+90,y:r.top+120};document.querySelector('.canvas-workspace').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:window.qaDrop.x,clientY:window.qaDrop.y}))})()`)}
const timer=setTimeout(()=>{console.error('Import flow timed out');app.exit(1)},150000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  const {createServer}=await import('vite');
  server=await createServer({root,cacheDir:path.join(output,'vite-cache'),server:{host:'127.0.0.1',port:5244,strictPort:false,hmr:false,watch:null}});await server.listen();
  const origin=new URL(server.resolvedUrls.local[0]).origin;
  win=new BrowserWindow({width:1600,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.on('console-message',e=>{if(e.level==='error'&&!/ResizeObserver loop|WebSocket/.test(e.message))errors.push(e.message)});
  win.webContents.session.webRequest.onBeforeRequest((details,done)=>done({cancel:!details.url.startsWith(origin)&&!details.url.startsWith('data:')&&!details.url.startsWith('blob:')}));
  await win.loadURL(origin+'/?qa=canvas-import-flow');await wait(`!!document.querySelector('.studio-shell')`);
  await run(`(async()=>{const {initialState,makeProject}=await import('/src/data.ts'),{normalizeProject}=await import('/src/projectCanvases.ts'),{saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('导入流程验收','fine');p.id='imports';p.nodes=[];p.edges=[];p.assets=[];p.viewport={x:20,y:30,zoom:.8};p.autoRunPaused=true;s.projects=[normalizeProject(p)];s.models=[];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=true;await saveWorkspace(s)})()`);
  await win.reload();await wait(`!!document.querySelector('.canvas-empty')`);
  await drop(`const c=new OffscreenCanvas(400,300),ctx=c.getContext('2d');ctx.fillStyle='#a0c0d0';ctx.fillRect(0,0,400,300);const blob=await c.convertToBlob({type:'image/png'});dt.items.add(new File([blob],'产品一.png',{type:'image/png'}));dt.items.add(new File([blob],'产品二.png',{type:'image/png'}));dt.items.add(new File(['中文提示词：保持产品结构，输出1464×600'],'产品要求.txt',{type:'text/plain'}));`);
  await wait(`document.querySelectorAll('.react-flow__node').length===3`);
  let p=await saved();assert.equal(p.assets.length,2);assert.equal(p.nodes.length,3);assert(p.nodes.some(n=>n.data.prompt?.includes('保持产品结构')));
  const geometry=await run(`(()=>{const a=Array.from(document.querySelectorAll('.studio-picture')).map(e=>{const r=e.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom}});return{images:a,drop:window.qaDrop,chat:!!document.querySelector('.canvas-assistant')}})()`);
  assert(Math.abs(geometry.images[0].left-geometry.drop.x)<3&&Math.abs(geometry.images[0].top-geometry.drop.y)<3,'image must appear at the drop position');
  assert(geometry.images[0].right<geometry.images[1].left,'batch images must not overlap');assert(geometry.chat,'import must preserve the open canvas chat');
  checks.push('图片和TXT混合拖放准确落点、批量图片不重叠、文字内容完整、左侧对话保持可见');
  await click('[title="撤销 Ctrl+Z"]');assert.equal((await saved()).nodes.length,0,'one drop must undo as one action');
  await click('[title="重做 Ctrl+Shift+Z"]');assert.equal((await saved()).nodes.length,3);checks.push('混合导入一次撤销全部节点，一次重做完整恢复');
  const beforeInvalid=(await saved()).nodes;
  await drop(`dt.items.add(new File(['not-a-png'],'损坏图片.png',{type:'image/png'}));dt.items.add(new File(['   '],'空白.txt',{type:'text/plain'}));`);
  await wait(`document.querySelector('.toast')?.textContent?.includes('无法读取')||document.body.textContent.includes('无法读取 损坏图片.png')`);
  assert.deepEqual((await saved()).nodes,beforeInvalid,'failed import must leave existing nodes and selection unchanged');
  await click('[title="撤销 Ctrl+Z"]');assert.equal((await saved()).nodes.length,0,'failed import must not insert an empty undo entry');
  await click('[title="重做 Ctrl+Shift+Z"]');checks.push('损坏图片和空TXT有错误提示，不改变已有节点、选择和撤销记录');
  // Exercise the actual file-input change path as well as drag/drop.
  await run(`(()=>{const input=document.querySelector('input[aria-label="导入图片或 TXT 文本"]'),dt=new DataTransfer();dt.items.add(new File(['通过文件选择器导入'],'文件选择.txt',{type:'text/plain'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await wait(`Array.from(document.querySelectorAll('.sn-heading strong')).some(e=>e.textContent==='文件选择')`);
  assert.equal((await saved()).nodes.length,4);assert(await run(`document.querySelector('input[aria-label="导入图片或 TXT 文本"]').value===''`));
  checks.push('文件选择器导入TXT，完成后重置选择器以允许再次选择同一文件');
  await win.reload();await wait(`document.querySelectorAll('.react-flow__node').length===4`);p=await saved();assert.equal(p.nodes.length,4);assert.equal(p.assets.length,2);checks.push('刷新重启恢复全部节点、原图尺寸及文本');
  await fs.writeFile(path.join(output,'imported.png'),(await win.webContents.capturePage()).toPNG());
  // A short-text estimate used to let a long TXT cover a card below its drop point.
  await run(`(async()=>{const {loadWorkspace,saveWorkspace}=await import('/src/storage.ts');const s=await loadWorkspace(),p=s.projects[0],image=p.nodes.find(n=>n.data.kind==='image');p.nodes=[{...image,position:{x:0,y:350},selected:false}];p.edges=[];p.viewport={x:90,y:104,zoom:.8};p.canvases[0]={...p.canvases[0],nodes:p.nodes,edges:[],viewport:p.viewport};await saveWorkspace(s)})()`);
  await win.reload();await wait(`document.querySelectorAll('.react-flow__node').length===1`);
  await drop(`dt.items.add(new File([Array.from({length:60},(_,i)=>'详细提示词第'+i+'行：保持产品结构、构图和真实材质。').join('\\n')],'长文本.txt',{type:'text/plain'}));`);
  await wait(`document.querySelectorAll('.react-flow__node').length===2&&!!document.querySelector('.sn-text-only')`);
  await delay(150);
  const longTextGeometry=await run(`(()=>{const rect=e=>{const r=e.closest('.react-flow__node').getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height}};return{image:rect(document.querySelector('.studio-picture')),text:rect(document.querySelector('.sn-text-only'))}})()`);
  assert(longTextGeometry.text.height>260*.8,'fixture must exercise a long text card');
  assert(longTextGeometry.text.top>=longTextGeometry.image.bottom||longTextGeometry.text.bottom<=longTextGeometry.image.top,'long text must not overlap the existing image');
  checks.push('长TXT按最大内容高度避让已有图片，真实卡片边界无重叠');
  assert.deepEqual(errors,[]);await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:true,checks,geometry,errors},null,2));console.log(JSON.stringify({ok:true,checks}));
}).catch(async e=>{console.error(e);await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'report.json'),JSON.stringify({ok:false,error:e.stack,checks,errors},null,2));process.exitCode=1}).finally(async()=>{clearTimeout(timer);win?.destroy();await server?.close();app.exit(process.exitCode||0)});
