// Native mouse/keyboard regression suite. Dedicated profile/cache; no model requests.
const { app, BrowserWindow, clipboard, ClipboardItem } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'canvas-native-interactions-smoke');
const phase = process.argv.includes('--baseline') ? 'before' : 'after';
app.setPath('userData', path.join(output, 'profile-' + phase + '-' + Date.now()));
let win, server, clipboardBackup;
const report = { phase, checks: [], failures: [], errors: [] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function wait(code) {
  for (let i = 0; i < 180; i++) { if (await run(code)) return; await delay(50); }
  throw new Error('Timed out: ' + code);
}
async function snapshot() {
  await run(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  return run(`import('/src/storage.ts').then(m=>m.loadWorkspace()).then(s=>({nodes:s.projects[0].nodes.map(n=>({id:n.id,position:n.position,parentId:n.parentId,hidden:!!n.hidden,selected:!!n.selected,kind:n.data.kind,collapsed:!!n.data.collapsed,generationSettings:n.data.generationSettings})),edges:s.projects[0].edges.map(e=>({id:e.id,source:e.source,target:e.target,selected:!!e.selected}))}))`);
}
async function point(selector, x = .5, y = .5) {
  return run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing selector '+${JSON.stringify(selector)});const r=e.getBoundingClientRect();return{x:Math.round(r.left+r.width*${x}),y:Math.round(r.top+r.height*${y})}})()`);
}
async function clickPoint(p, modifiers = []) {
  win.webContents.sendInputEvent({ type: 'mouseMove', ...p, modifiers });
  win.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1, modifiers });
  win.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1, modifiers });
  await delay(150);
}
async function click(selector, modifiers = []) { await clickPoint(await point(selector, .35, .35), modifiers); }
async function keys(keyCode, modifiers = []) {
  for (const modifier of modifiers) win.webContents.sendInputEvent({ type: 'keyDown', keyCode: modifier === 'control' ? 'Control' : 'Shift' });
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  for (const modifier of [...modifiers].reverse()) win.webContents.sendInputEvent({ type: 'keyUp', keyCode: modifier === 'control' ? 'Control' : 'Shift' });
  await delay(220);
}
async function dragPoints(start, end, modifiers = []) {
  for (const modifier of modifiers) win.webContents.sendInputEvent({ type: 'keyDown', keyCode: modifier === 'control' ? 'Control' : 'Shift' });
  win.webContents.sendInputEvent({ type: 'mouseMove', ...start, modifiers });
  win.webContents.sendInputEvent({ type: 'mouseDown', ...start, button: 'left', clickCount: 1, modifiers });
  for (let i = 1; i <= 20; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(start.x + (end.x-start.x)*i/20), y: Math.round(start.y + (end.y-start.y)*i/20), button: 'left', buttons: 1, modifiers });
    await delay(16);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', ...end, button: 'left', clickCount: 1, modifiers });
  for (const modifier of [...modifiers].reverse()) win.webContents.sendInputEvent({ type: 'keyUp', keyCode: modifier === 'control' ? 'Control' : 'Shift' });
  await delay(200);
}
async function seed(selected = [], edges = [], patches = {}) {
  await run(`(async()=>{const {initialState,makeProject}=await import('/src/data.ts');const {normalizeProject}=await import('/src/projectCanvases.ts');const {saveWorkspace}=await import('/src/storage.ts');const s=initialState(),p=makeProject('原生画布交互验收','fine');p.id='native-interactions';p.autoRunPaused=true;p.nodes=[
    {id:'image-a',type:'studio',position:{x:80,y:100},data:{kind:'image',label:'图片A',url:'/images/interior.jpg',width:1200,height:900}},
    {id:'image-b',type:'studio',position:{x:580,y:100},data:{kind:'image',label:'图片B',url:'/images/interior.jpg',width:1200,height:900}},
    {id:'generate',type:'studio',position:{x:1120,y:100},data:{kind:'generate',label:'生成图片',operation:'generate'}},
    {id:'text',type:'studio',position:{x:80,y:760},data:{kind:'prompt',label:'文本',prompt:'测试提示词，不调用模型'}}
  ].map(n=>({...n,data:{...n.data,...(${JSON.stringify(patches)})[n.id]},selected:${JSON.stringify(selected)}.includes(n.id)}));p.edges=${JSON.stringify(edges)};p.viewport={x:30,y:70,zoom:.65};s.projects=[normalizeProject(p)];s.models=[];s.activeProjectId=p.id;s.activeMode='canvas';s.view='canvas';s.sidebarCollapsed=true;await saveWorkspace(s)})()`);
  await win.reload();
  await wait(`document.querySelectorAll('.studio-picture img').length===2&&Array.from(document.querySelectorAll('.studio-picture img')).every(i=>i.complete&&i.naturalWidth)`);
  if (await run(`!!document.querySelector('.canvas-assistant')`)) await click('button[aria-label="画布对话"]');
  await delay(150);
}
async function check(name, fn) {
  try { const result = await fn(); report.checks.push({ name, ok: true, ...result }); console.log('PASS', name); }
  catch (error) {
    report.failures.push({ name, error: String(error), state: await snapshot().catch(()=>null) });
    console.error('FAIL', name, String(error));
    await fs.writeFile(path.join(output, phase+'-failure-'+report.failures.length+'.png'), (await win.webContents.capturePage()).toPNG());
  }
}
const selection = state => state.nodes.filter(n=>n.selected).map(n=>n.id).sort();
const position = (state,id) => state.nodes.find(n=>n.id===id).position;
const timer = setTimeout(()=>app.exit(1), 240000);
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  const { createServer } = await import('vite');
  server=await createServer({root,cacheDir:path.join(output,'vite-cache'),server:{host:'127.0.0.1',port:5242,strictPort:true,hmr:false,watch:null}});
  await server.listen();
  win=new BrowserWindow({width:1800,height:1100,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true,backgroundThrottling:false}});
  win.webContents.on('console-message',event=>{if(event.level==='error'&&!/WebSocket|vite.*connect|ResizeObserver loop/.test(event.message))report.errors.push(event.message)});
  await win.loadURL('http://127.0.0.1:5242/?qa=native-interactions');await wait(`!!document.querySelector('.studio-shell')`);
  await check('Shift多选/取消图片表面',async()=>{
    await seed();await click('[data-id="image-a"] .image-result-preview');
    await click('[aria-label="返回画布"]');
    await click('[data-id="image-b"] .image-result-preview',['shift']);
    let s=await snapshot();assert.deepEqual(selection(s),['image-a','image-b']);
    if(await run(`!!document.querySelector('[aria-label="返回画布"]')`))await click('[aria-label="返回画布"]');
    await click('[data-id="image-b"] .image-result-preview',['shift']);
    assert.deepEqual(selection(await snapshot()),['image-a']);return {selection:selection(s)};
  });
  await check('Ctrl从空白框选两个图片',async()=>{
    await seed();const a=await point('[data-id="image-a"]',0,0),b=await point('[data-id="image-b"]',1,1);
    await dragPoints({x:a.x-25,y:a.y-25},{x:b.x+20,y:b.y+20},['control']);
    const s=await snapshot();assert.deepEqual(selection(s),['image-a','image-b']);return {selection:selection(s)};
  });
  await check('Ctrl从图片表面起框选且不移动图片',async()=>{
    await seed();const before=await snapshot(),a=await point('[data-id="image-a"] .image-result-preview',.2,.2),b=await point('[data-id="image-b"]',1,1);
    await dragPoints(a,{x:b.x+20,y:b.y+20},['control']);const s=await snapshot();
    assert.deepEqual(selection(s),['image-a','image-b']);
    assert.deepEqual(position(s,'image-a'),position(before,'image-a'));assert.deepEqual(position(s,'image-b'),position(before,'image-b'));
    return {selection:selection(s)};
  });
  await check('CtrlShift框选追加保留先前文本选择',async()=>{
    await seed(['text']);const a=await point('[data-id="image-a"]',0,0),b=await point('[data-id="image-b"]',1,1);
    await dragPoints({x:a.x-25,y:a.y-25},{x:b.x+20,y:b.y+20},['control','shift']);
    assert.deepEqual(selection(await snapshot()),['image-a','image-b','text']);return {preserved:true};
  });
  await check('图片表面键盘Enter打开配置且保留焦点语义',async()=>{
    await seed();await run(`document.querySelector('[data-id="image-a"] .image-result-preview').focus()`);await keys('Enter');
    assert.deepEqual(selection(await snapshot()),['image-a']);assert(await run(`!!document.querySelector('[aria-label="返回画布"]')`));return {opened:true};
  });
  await check('图片表面拖动多节点并撤销重做',async()=>{
    await seed(['image-a','image-b']);const before=await snapshot(),start=await point('[data-id="image-a"] .image-result-preview');
    await dragPoints(start,{x:start.x+90,y:start.y+45});const moved=await snapshot();
    const dx=position(moved,'image-a').x-position(before,'image-a').x;
    assert(dx>100,'图片A实际移动');assert(Math.abs(position(moved,'image-b').x-position(before,'image-b').x-dx)<1,'两图同步移动');
    assert.deepEqual(selection(moved),['image-a','image-b']);
    await keys('Z',['control']);const undone=await snapshot();assert.deepEqual(position(undone,'image-a'),position(before,'image-a'));assert.deepEqual(position(undone,'image-b'),position(before,'image-b'));
    await keys('Z',['control','shift']);const redone=await snapshot();assert.deepEqual(position(redone,'image-a'),position(moved,'image-a'));assert.deepEqual(position(redone,'image-b'),position(moved,'image-b'));return {dx};
  });
  await check('原生CtrlC/V复制粘贴和撤销',async()=>{
    await seed(['image-a','image-b'],[{id:'test-edge',source:'image-a',target:'image-b'}],{'image-b':{kind:'result',generationSettings:{operation:'repair',count:1,params:{},references:[{nodeId:'image-a',role:'source'}],visualInputs:{selectionMaskSourceId:'image-a',selectionMask:'data:mask'}}}});
    clipboardBackup=await Promise.all((await clipboard.read()).map(async item=>new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await item.getType(type)]))))));
    await keys('C',['control']);await keys('V',['control']);
    const pasted=await snapshot();assert.equal(pasted.nodes.length,6,'新增两节点');assert.equal(pasted.edges.length,2,'内部连接随副本保留');assert.equal(selection(pasted).length,2);
    const copiedSource=pasted.nodes.find(n=>n.selected&&n.kind==='image'),copiedResult=pasted.nodes.find(n=>n.selected&&n.kind==='result');
    assert.equal(copiedResult.generationSettings.references[0].nodeId,copiedSource.id,'历史参考应指向副本');
    assert.equal(copiedResult.generationSettings.visualInputs.selectionMaskSourceId,copiedSource.id,'历史选区应指向副本');
    await keys('Z',['control']);assert.equal((await snapshot()).nodes.length,4);return {nodes:pasted.nodes.length,edges:pasted.edges.length,historyReferencesRemapped:true};
  });
  await check('分组折叠/展开/解组和撤销',async()=>{
    await seed(['image-a','image-b']);await keys('G',['control']);let s=await snapshot();const group=s.nodes.find(n=>n.kind==='group');assert(group);assert.equal(s.nodes.filter(n=>n.parentId===group.id).length,2);
    await click(`[data-id="${group.id}"] [aria-label="折叠分组"]`);s=await snapshot();assert(s.nodes.find(n=>n.id===group.id).collapsed);assert(s.nodes.filter(n=>n.parentId===group.id).every(n=>n.hidden));
    await click(`[data-id="${group.id}"] [aria-label="展开分组"]`);s=await snapshot();assert(s.nodes.filter(n=>n.parentId===group.id).every(n=>!n.hidden));
    await keys('G',['control','shift']);s=await snapshot();assert(!s.nodes.some(n=>n.kind==='group'));assert(s.nodes.filter(n=>n.id.startsWith('image-')).every(n=>!n.parentId&&!n.hidden));
    await keys('Z',['control']);assert((await snapshot()).nodes.some(n=>n.kind==='group'));return {groupId:group.id};
  });
  await check('删除图片及连接/撤销恢复',async()=>{
    await seed(['image-a'],[{id:'delete-edge',source:'image-a',target:'generate'}]);await keys('Delete');let s=await snapshot();assert(!s.nodes.some(n=>n.id==='image-a'));assert.equal(s.edges.length,0);
    await keys('Z',['control']);s=await snapshot();assert(s.nodes.some(n=>n.id==='image-a'));assert.equal(s.edges.length,1);return {nodes:s.nodes.length,edges:s.edges.length};
  });
  await check('原生连线/选择断线/撤销恢复',async()=>{
    await seed();const from=await point('[data-id="image-b"] .react-flow__handle.source'),to=await point('[data-id="generate"] .react-flow__handle.target');await dragPoints(from,to);
    let s=await snapshot();assert.equal(s.edges.length,1);assert.equal(s.edges[0].source,'image-b');assert.equal(s.edges[0].target,'generate');
    const mid=await run(`(()=>{const p=document.querySelector('.react-flow__edge-path'),v=p.getPointAtLength(p.getTotalLength()/2),q=new DOMPoint(v.x,v.y).matrixTransform(p.getScreenCTM());return{x:Math.round(q.x),y:Math.round(q.y)}})()`);await clickPoint(mid);await keys('Delete');s=await snapshot();assert.equal(s.edges.length,0);assert.equal(s.nodes.length,4);
    await keys('Z',['control']);assert.equal((await snapshot()).edges.length,1);return {restored:true};
  });
  report.ok=report.failures.length===0&&report.errors.length===0;
}).catch(error=>{report.ok=false;report.error=String(error);console.error(error)}).finally(async()=>{
  clearTimeout(timer);
  try { if(clipboardBackup)await clipboard.write(clipboardBackup); }
  catch(error) {report.ok=false;report.errors.push('Clipboard restore: '+String(error));}
  await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,phase+'.json'),JSON.stringify(report,null,2));
  win?.destroy();await server?.close();app.exit(report.ok?0:1);
});
