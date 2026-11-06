// Isolated hidden Electron acceptance. Synthetic pixels; provider boundary is mocked.
// No real account, model network request or installed-client profile is used.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const output = path.resolve('build-cache/visual-editor-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server;
const checks = [], screenshots = [], downloads = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code, limit = 300) {
  for (let count = 0; count < limit; count++) {
    if (await evaluate(`Boolean(${code})`)) return;
    await delay(100);
  }
  throw new Error('UI timeout: ' + code);
}
const click = label => evaluate(`(() => { const target = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)}); if (!target || target.disabled) throw new Error('Button unavailable: ' + ${JSON.stringify(label)}); target.click(); })()`);
const input = (selector, value) => evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) throw new Error('Input missing'); Object.getOwnPropertyDescriptor(element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(element, ${JSON.stringify(value)}); element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); })()`);
async function screenshot(name) {
  await delay(250);
  await fs.writeFile(path.join(output, name), (await win.webContents.capturePage()).toPNG());
  screenshots.push(name);
}
async function mount(withModel = false) {
  await evaluate(`window.mountEditor(${withModel})`);
  await waitFor(`document.querySelector('.editor-artboard canvas') && document.querySelectorAll('.editor-layer-item').length === 1`);
  await delay(150);
}
async function savedPixel(x, y) {
  return evaluate(`(async () => { const image = new Image(); await new Promise((resolve,reject)=>{ image.onload=resolve; image.onerror=reject; image.src=window.saved.url; }); const canvas = document.createElement('canvas'); canvas.width=image.naturalWidth; canvas.height=image.naturalHeight; const context=canvas.getContext('2d'); context.drawImage(image,0,0); return [...context.getImageData(${x},${y},1,1).data]; })()`);
}
async function layerPixel(name, x, y) {
  return evaluate(`(async () => { const image = new Image(); await new Promise((resolve,reject)=>{ image.onload=resolve; image.onerror=reject; image.src=window.saved.layers.find(layer=>layer.name===${JSON.stringify(name)}).src; }); const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const context=canvas.getContext('2d');context.drawImage(image,0,0);return [...context.getImageData(${x},${y},1,1).data]; })()`);
}
const timeout = setTimeout(() => { console.error('Editor visual smoke timeout'); app.exit(1); }, 150000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect x="65" y="55" width="830" height="610" rx="35" fill="#eef0e9"/><rect x="335" y="185" width="290" height="345" rx="42" fill="#c62828"/><rect x="365" y="200" width="230" height="35" rx="12" fill="#ea8980"/><text x="480" y="380" text-anchor="middle" font-family="Arial" font-size="48" fill="#fff">TWIN</text><text x="480" y="600" text-anchor="middle" font-family="Arial" font-size="24" fill="#59615d">Synthetic editor acceptance</text></svg>`;
  const source = 'data:image/png;base64,' + (await require('sharp')(Buffer.from(svg)).png().toBuffer()).toString('base64');
  const syntheticMask = async (rect) => 'data:image/png;base64,' + (await require('sharp')(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect width="960" height="720" fill="black"/><rect ${rect} fill="white"/></svg>`)).png().toBuffer()).toString('base64');
  const productMask = await syntheticMask('x="335" y="185" width="290" height="345"');
  const captionMask = await syntheticMask('x="180" y="560" width="600" height="70"');
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh"><meta charset="utf-8"><title>Editor isolated acceptance</title><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React from 'react'; import {createRoot} from 'react-dom/client'; import ImageEditor from '/src/components/ImageEditor.tsx'; import '/src/styles.css';
const root=createRoot(document.getElementById('root')); let revision=0;
Object.assign(document.documentElement.style, {}); const style=document.createElement('style');style.textContent=':root{--canvas-surface:#fff;--canvas-muted-surface:#f1f3f6;--canvas-line:#dce1e9;--canvas-text:#20242d;--canvas-muted:#6c7483}body{margin:0}';document.head.append(style);
window.requests=[];window.notices=[];window.transportMode='error';
const productMask=${JSON.stringify(productMask)},captionMask=${JSON.stringify(captionMask)};
const originalFetch=window.fetch.bind(window);window.fetch=async (url,options)=>{
 if(String(url)==='/api/studio/model') { const body=JSON.parse(options.body);window.requests.push(body);if(window.transportMode==='hold')return new Promise((resolve,reject)=>{if(options.signal.aborted)reject(new DOMException('Cancelled','AbortError'));else options.signal.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});});
 let data={ok:false,error:'合成接口故障 · 验证原图保留',elapsedMs:1};
 if(window.transportMode==='cutout')data={ok:true,images:[productMask]};
 if(window.transportMode==='semantic')data=body.action==='chat'?{ok:true,text:JSON.stringify({parts:[{name:'产品主体',description:'红色产品主体'},{name:'背景标题',description:'底部标题文字区域'}],texts:[{text:'TWIN',x:0.42,y:0.47,width:0.16,height:0.08}]})}:{ok:true,images:[body.prompt.includes('底部标题文字区域')?captionMask:productMask]};
 return new Response(JSON.stringify({data}),{status:200,headers:{'content-type':'application/json'}}); }
 return originalFetch(url,options);
};
const asset={id:'synthetic-image',name:'测试产品 · 合成像素',url:${JSON.stringify(source)},width:960,height:720,version:1,status:'source',origin:'import',createdAt:new Date().toISOString()};
const model={id:'smoke-model',name:'验收模拟接口',provider:'Test',baseUrl:'https://example.invalid',modelId:'synthetic-edit',category:'image',capabilities:['image','edit'],status:'unverified',concurrency:1};
const planner={...model,id:'smoke-planner',name:'验收语义分析接口',modelId:'synthetic-vision',category:'reasoning',capabilities:['text','vision']};
window.mountEditor=(withModel=false)=>{window.saved=null;window.editorClosed=false;root.render(<ImageEditor key={++revision} asset={asset} models={withModel?[model,planner]:[]} onSave={value=>{window.saved=value}} onClose={()=>{window.editorClosed=true}} onNotify={text=>window.notices.push(text)}/>)};window.mountEditor();
`);
  const { createServer } = await import('vite');
  server = await createServer({ root: path.resolve('.'), cacheDir: path.join(output, 'vite-cache'), server: { host: '127.0.0.1', port: 5231, strictPort: true } });
  await server.listen();
  win = new BrowserWindow({ width: 1366, height: 900, useContentSize: true, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.on('render-process-gone', (_event, details) => console.error('Renderer stopped', details));
  win.webContents.on('console-message', (_event, ...values) => { if (values[0] === 3 || values[0]?.level === 'error') console.error('Renderer:', values.map(value => typeof value === 'object' ? value.message : String(value).slice(0, 500)).join(' ')); });
  win.webContents.session.on('will-download', (_event, item) => {
    const target = path.join(output, item.getFilename()); item.setSavePath(target);
    item.once('done', (_event, state) => { downloads.push({ target, state }); });
  });
  await win.loadURL('http://127.0.0.1:5231/build-cache/visual-editor-smoke/index.html');
  await waitFor(`document.querySelector('.editor-artboard canvas')`);
  await delay(250);
  await screenshot('editor-1366.png');
  await evaluate(`document.querySelector('[aria-label="新建空白图层"]').click()`);
  await waitFor(`document.querySelectorAll('.editor-layer-item').length===2`);
  for (const format of ['psd', 'psb']) {
    await input('[aria-label="导出格式"]', format); await click('导出');
    for (let i=0; i<200 && !downloads.some(item=>item.target.endsWith('.'+format)); i++) await delay(100);
    const download = downloads.find(item=>item.target.endsWith('.'+format));
    assert(download, format + ' download missing'); assert.equal(download.state, 'completed');
    const bytes=await fs.readFile(download.target);assert.equal(bytes.toString('ascii',0,4),'8BPS');assert.equal(bytes.readUInt16BE(4),format==='psb'?2:1);
    await waitFor(`!document.querySelector('.editor-job')`);
  }
  checks.push('Real PSD and PSB files downloaded with valid signatures and distinct format versions');
  await click('保存新版本'); await waitFor('!!window.saved');
  assert.equal(await evaluate('window.saved.layers.at(-1).type'), 'blank');
  assert.equal(await evaluate('window.saved.layers.at(-1).text'), undefined);
  assert.equal((await savedPixel(0,0))[3],0);
  assert.deepEqual((await savedPixel(480,450)), [198,40,40,255]);
  checks.push('New layer contains no text or image, and saving retains transparent canvas corners and source pixels');

  await mount(); await click('调色'); await screenshot('editor-color-1366.png');
  await input('.editor-action-properties input[type="range"]','50'); await click('应用调色');
  await waitFor(`document.querySelectorAll('.editor-layer-item').length===2 && !document.querySelector('.editor-job')`);
  await click('保存新版本'); await waitFor('!!window.saved');
  const adjusted=await savedPixel(480,450);assert(Math.abs(adjusted[0]-99)<=1,JSON.stringify(adjusted));
  assert.equal((await savedPixel(0,0))[3],0);assert.equal(await evaluate('window.saved.layers[0].visible'),false);
  checks.push('Local brightness changes real pixels, preserves alpha and retains hidden original');

  await mount(); await click('快捷编辑'); await input('.editor-action-properties textarea','将背景改为暖灰色'); await click('执行快捷编辑');
  await waitFor(`document.querySelector('.editor-job-error')?.textContent.includes('API 设置')`);
  assert.equal(await evaluate('window.requests.length'),0);
  checks.push('Missing image model is reported before any provider request');

  await mount(true); await click('快捷编辑'); await input('.editor-action-properties textarea','保留产品，调整背景'); await click('执行快捷编辑');
  await waitFor(`document.querySelector('.editor-job-error')?.textContent.includes('合成接口故障')`);
  assert.equal(await evaluate(`document.querySelectorAll('.editor-layer-item').length`),1);
  await evaluate(`window.transportMode='hold'`);await click('执行快捷编辑');
  await waitFor(`document.querySelector('.editor-job') && window.requests.length===2`);await click('取消处理');
  await waitFor(`document.querySelector('.editor-job-error')?.textContent.includes('已取消处理')`);
  assert.equal(await evaluate(`document.querySelectorAll('.editor-layer-item').length`),1);
  checks.push('Explicit mocked provider error and cancellation retain source layers; no generated result is fabricated');

  await click('多角度');await waitFor(`document.querySelector('dialog[open]')`);await click('主体');
  await screenshot('multi-angle-subject-1366.png');await click('摄像头');await screenshot('multi-angle-camera-1366.png');
  await input('[aria-label="旋转数值"]','56');await input('[aria-label="倾斜数值"]','15');
  await evaluate(`window.transportMode='error'`);await click('立即使用');
  await waitFor(`!document.querySelector('dialog[open]') && window.requests.length===3 && !document.querySelector('.editor-job')`);
  const prompt=await evaluate('window.requests.at(-1).prompt');assert(prompt.includes('56'));assert(prompt.includes('15'));assert(prompt.includes('摄像机模式'));
  checks.push('Subject and camera previews render, and Immediate Use dispatches chosen signed angle settings through the model boundary');

  await mount(true);await evaluate(`window.transportMode='cutout'`);await click('去背景');await click('执行去背景');
  await waitFor(`document.querySelectorAll('.editor-layer-item').length===2 && !document.querySelector('.editor-job')`);
  await click('保存新版本');await waitFor('!!window.saved');
  assert.deepEqual(await savedPixel(480,450),[198,40,40,255]);assert.equal((await savedPixel(100,100))[3],0);
  assert.equal(await evaluate('window.saved.layers[0].visible'),false);
  await screenshot('cutout-success.png');
  checks.push('Mocked black-white mask response produces an actual transparent cutout from source pixels, with original retained');

  await mount(true);await evaluate(`window.transportMode='semantic'`);await click('拆分图层');
  await evaluate(`document.querySelectorAll('.editor-checkbox input')[0].click();document.querySelectorAll('.editor-checkbox input')[1].click()`);
  await click('执行拆分图层');await waitFor(`document.querySelectorAll('.editor-layer-item').length===5 && !document.querySelector('.editor-job')`);
  await click('保存新版本');await waitFor('!!window.saved');
  assert.deepEqual(await savedPixel(480,450),[198,40,40,255]);assert.deepEqual(await savedPixel(100,100),[238,240,233,255]);
  assert.equal((await layerPixel('产品主体',100,100))[3],0);assert.equal((await layerPixel('背景（遮挡区透明）',480,450))[3],0);
  assert.equal(await evaluate(`window.saved.layers.find(layer=>layer.type==='text').text`),'TWIN');
  assert.equal(await evaluate(`window.saved.layers.find(layer=>layer.type==='text').visible`),false);
  await screenshot('semantic-split-success.png');
  checks.push('Mocked semantic planner plus separate real mask extractions yields independent transparent objects, cutout background and hidden editable OCR text');

  await mount();await evaluate(`document.querySelector('[aria-label="新建空白图层"]').click()`);await waitFor(`document.querySelectorAll('.editor-layer-item').length===2`);
  await evaluate(`document.querySelector('[aria-label="返回上一页"]').click()`);await waitFor(`document.querySelector('[role="alertdialog"]')`);
  assert.equal(await evaluate('window.editorClosed'),false);await click('继续编辑');await waitFor(`!document.querySelector('[role="alertdialog"]')`);
  await evaluate(`document.querySelector('[aria-label="返回上一页"]').click()`);await waitFor(`document.querySelector('[role="alertdialog"]')`);
  await evaluate(`Array.from(document.querySelectorAll('[role="alertdialog"] button')).find(button=>button.textContent==='保存新版本').click()`);
  await waitFor(`window.saved && window.editorClosed`);assert.equal(await evaluate('window.saved.layers.at(-1).type'),'blank');
  checks.push('Dirty-close sheet preserves edits on Continue and saves the complete new version before closing');

  win.setContentSize(1024,768);await mount();await click('拆分图层');await screenshot('editor-split-1024.png');
  const bounds=await evaluate(`(() => { const shell=document.querySelector('.editor-shell').getBoundingClientRect();const inspector=document.querySelector('.editor-inspector').getBoundingClientRect();const tools=document.querySelector('.editor-quick-tools').getBoundingClientRect();return {shellRight:shell.right,width:innerWidth,inspectorRight:inspector.right,toolsRight:tools.right}; })()`);
  assert(bounds.shellRight<=bounds.width && bounds.inspectorRight<=bounds.width && bounds.toolsRight<=bounds.width,JSON.stringify(bounds));
  await click('多角度');await waitFor(`document.querySelector('dialog[open]')`);await screenshot('multi-angle-1024.png');
  const dialogBounds=await evaluate(`(() => {const box=document.querySelector('dialog').getBoundingClientRect();return {left:box.left,top:box.top,right:box.right,bottom:box.bottom,width:innerWidth,height:innerHeight};})()`);
  assert(dialogBounds.left>=0 && dialogBounds.top>=0 && dialogBounds.right<=dialogBounds.width && dialogBounds.bottom<=dialogBounds.height,JSON.stringify(dialogBounds));
  checks.push('Editor and multi-angle panels stay inside 1024×768 viewport');
  const report={passed:true,syntheticImages:true,mockedModelBoundary:true,paidCalls:0,providerRequests:await evaluate('window.requests.length'),checks,screenshots,downloads};
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  clearTimeout(timeout);win.destroy();await server.close();app.exit(0);
}).catch(async error=>{console.error(error);clearTimeout(timeout);if(win&&!win.isDestroyed()){await screenshot('failure.png').catch(()=>{});console.error(await evaluate('document.body.innerText').catch(()=>''));win.destroy();}await server?.close();app.exit(1);});
