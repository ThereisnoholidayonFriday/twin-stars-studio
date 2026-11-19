// Isolated synthetic acceptance. Never opens user storage, credentials or models.
const { app, BrowserWindow, protocol, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const output = process.env.TWIN_SMOKE_OUTPUT, runId = process.env.TWIN_SMOKE_RUN_ID;
if (!output || !runId) { console.error('Use run-material-memory-smoke.cjs'); app.exit(1); }
app.setPath('userData', path.join(output, 'profile'));
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
const root = path.resolve(__dirname, '..');
let win, folders;
const errors = [], cases = [], wait = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const fixture = path.join(output, 'fixture'), input = path.join(output, 'input');
  await fs.mkdir(fixture, { recursive: true }); await fs.mkdir(input);
  const sharp = require('sharp');
  const bytes = await sharp(crypto.randomBytes(1600 * 1000 * 3), { raw: { width: 1600, height: 1000, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
  await fs.writeFile(path.join(input, 'product.jpg'), bytes);
  folders = require('../desktop/folder-reader.cjs').createFolderReader(app.getPath('userData'));
  const linked = await folders.grant(input, 'fixture-project');
  const service = require('../desktop/material-service.cjs').createMaterialService(app.getPath('userData'), folders);
  const manifest = await service.prepare(linked.id), file = manifest.files[0];
  const result = await service.extract({ folderId: linked.id, projectId: 'fixture-project', fileId: file.id, version: file.version, imageDelivery: 'local', includeSource: false });
  assert.equal(result.sourceData, ''); assert.ok(result.images[0].source.startsWith('twin-stars:'));
  const { transformWithEsbuild, build } = await import('vite');
  for (const name of ['imageThumbnail', 'materialImageReferences', 'modelReferences', 'workspaceCodec', 'workspaceHydration', 'latestWriter', 'storage']) {
    const source = await fs.readFile(path.join(root, 'src', name + '.ts'), 'utf8');
    const compiled = await transformWithEsbuild(source, name + '.ts', { format: 'esm', target: 'es2022' });
    await fs.writeFile(path.join(fixture, name + '.js'), compiled.code.replace(/from "\.\/(latestWriter|workspaceCodec|workspaceHydration)"/g, 'from "./$1.js"'));
  }
  await fs.writeFile(path.join(fixture, 'fixture.json'), JSON.stringify({ image: result.images[0], hash: crypto.createHash('sha256').update(bytes).digest('hex'), originalBytes: bytes.length }));
  const thumbnailPath = path.join(root, 'src/components/CanvasThumbnail.tsx').replace(/\\/g, '/');
  await fs.writeFile(path.join(fixture, 'preview-entry.tsx'), `import {createRoot} from 'react-dom/client';import CanvasThumbnail from ${JSON.stringify(thumbnailPath)};export function mount(source){const root=document.createElement('div');root.id='previews';root.style.cssText='display:grid;grid-template-columns:repeat(8,100px);gap:10px';document.body.append(root);createRoot(root).render(Array.from({length:1600},(_,i)=><CanvasThumbnail key={i} src={source} sourceWidth={1600} sourceHeight={1000} viewportOnly style={{width:100,height:100}} alt={'fixture '+i}/>));}`);
  await build({ configFile: false, root, logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' }, esbuild: { jsx: 'automatic' }, build: { outDir: path.join(fixture, 'viewer'), emptyOutDir: false, lib: { entry: path.join(fixture, 'preview-entry.tsx'), formats: ['es'], fileName: () => 'preview.js' } } });
  await fs.writeFile(path.join(fixture, 'index.html'), '<!doctype html><meta charset="utf-8"><h1>Memory acceptance</h1><script type="module" src="/test.js"></script>');
  await fs.writeFile(path.join(fixture, 'test.js'), `
import {createImageThumbnail} from './imageThumbnail.js';
import {embedLocalMaterialImages} from './materialImageReferences.js';
import {prepareModelImages} from './modelReferences.js';
import {saveWorkspace,loadWorkspace} from './storage.js';
const check=(value,message)=>{if(!value)throw Error(message)};
const violations=[];addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective));
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
(async()=>{
 const fixture=await(await fetch('/fixture.json')).json(), image=fixture.image;
 const baseline=performance.memory?.usedJSHeapSize;
 const assets=Array.from({length:1600},(_,i)=>({id:'asset-'+i,name:'synthetic '+i,url:image.source,width:image.width,height:image.height}));
 await saveWorkspace({version:1,projects:[{id:'fixture-project',assets}]});
 const loaded=await loadWorkspace();check(loaded.projects[0].assets.length===1600,'restore count');
 check(loaded.projects[0].assets.every(a=>a.url===image.source),'restore references');
 const metadataBytes=new Blob([JSON.stringify(loaded)]).size;check(metadataBytes<1024*1024,'metadata must stay compact');
 const preview=await createImageThumbnail(image.source,{width:image.width,height:image.height});
 const img=new Image();img.src=preview;await img.decode();check(img.naturalWidth===1280&&img.naturalHeight===800,'bounded preview');img.removeAttribute('src');URL.revokeObjectURL(preview);
 const original=await(await fetch(image.source)).blob();check(await digest(original)===fixture.hash,'original bytes');
 const [modelImage]=await prepareModelImages([assets[0]],new AbortController().signal);check(modelImage.startsWith('data:image/jpeg;base64,'),'model reference');
 const exported=await embedLocalMaterialImages({assets:[assets[0]],nested:{url:image.source}});check(exported.assets[0].url===modelImage&&exported.nested.url===modelImage,'portable export');
 const editor=new Image();editor.src=image.source;await editor.decode();check(editor.naturalWidth===1600&&editor.naturalHeight===1000,'editor original');editor.removeAttribute('src');
 const {mount}=await import('/viewer/preview.js');mount(image.source);
 const waitFor=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,50))}throw Error('preview visibility timeout')};
 await waitFor(()=>document.querySelectorAll('#previews img').length===1600&&document.querySelectorAll('#previews img[src]').length>0);
 const initiallyDecoded=document.querySelectorAll('#previews img[src]').length;check(initiallyDecoded<200,'offscreen previews must not decode');
 window.scrollTo(0,document.body.scrollHeight);
 await waitFor(()=>!document.querySelector('#previews img').hasAttribute('src')&&document.querySelector('#previews img:last-child').hasAttribute('src'));
 check(document.querySelectorAll('#previews img[src]').length<200,'scroll must release hidden previews');
 check(violations.length===0,'CSP violation');
 window.result={passed:true,cases:['1600 compact asset references','workspace save and reload','1280px preview','original SHA256 unchanged','model image resolution','portable nested export','editor original decode','viewport-only previews and scroll release','desktop CSP'],metadataBytes,initiallyDecoded,originalBytes:fixture.originalBytes,baselineHeap:baseline,finalHeap:performance.memory?.usedJSHeapSize};
})().catch(e=>window.result={passed:false,error:String(e.stack||e)});
`);
  const { desktopHandler } = await import('../desktop/protocol.mjs');
  protocol.handle('twin-stars', desktopHandler(fixture, { materialImage: require('../desktop/material-images.cjs').createMaterialImages(app.getPath('userData')).response }));
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(twin-stars:|blob:|data:)/.test(details.url) }));
  win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('render-process-gone', (_event, detail) => errors.push(detail.reason));
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  await win.loadURL('twin-stars://studio/');
  let uiResult;
  for (let i = 0; i < 300; i++) { uiResult = await win.webContents.executeJavaScript('window.result'); if (uiResult) break; await wait(100); }
  assert.equal(uiResult?.passed, true, JSON.stringify(uiResult)); assert.deepEqual(errors, []);
  cases.push(...uiResult.cases);
  await fs.writeFile(path.join(output, 'measurements.json'), JSON.stringify(uiResult, null, 2));
  await folders.close(); folders = undefined; win.destroy();
  await fs.writeFile(path.join(output, 'result.json'), JSON.stringify({ runId, passed: true, cases, modelCalls: 0 }));
  app.exit(0);
}).catch(async error => { console.error(error); await folders?.close(); win?.destroy(); app.exit(1); });
