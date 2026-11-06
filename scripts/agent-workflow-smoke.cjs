// Hidden Electron UI acceptance. Synthetic pixels and mocked canonical records;
// real React components, IPC service dispatch, hash verification and folder export.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { hash } = require('../desktop/service-storage.cjs');
const { assetProgress } = require('../desktop/asset-progress.cjs');
const output = path.resolve('build-cache/agent-workflow-smoke'), profile = path.join(output, 'profile-' + Date.now());
app.setPath('userData', profile); app.disableHardwareAcceleration();
let win, server;
const timer = setTimeout(() => app.exit(1), 120000);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code) { for (let i = 0; i < 300; i++) { if (await evaluate(code)) return; await delay(100); } throw new Error('UI timeout: ' + code); }
const click = text => evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`);
async function screenshot(name) {
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await delay(200); // Let the hidden Chromium surface paint the committed React frame.
  await fs.writeFile(path.join(output, name), (await win.webContents.capturePage()).toPNG());
}
app.whenReady().then(async () => {
  const root = path.join(profile, 'run'); await fs.mkdir(path.join(root, 'outputs/r1'), { recursive: true });
  const png = await require('sharp')({ create: { width: 320, height: 320, channels: 3, background: '#6497aa' } }).png().toBuffer();
  const image = { path: 'outputs/r1/D1-0.png', sha256: hash(png) };
  await fs.writeFile(path.join(root, image.path), png);
  const state = { state: 'production_active', approvals: { production: { valid: true, asset_ids: ['D1-0', 'D1-1'], max_total_attempts: 4, scope_hash: 'fixture' } }, attempts: [], selected_candidates: {}, reviews: {}, set_reviews: {} };
  const plan = { assets: ['D1-0', 'D1-1', 'D2-0', 'D3-0'].map(asset_id => ({ asset_id, logical_asset_id: asset_id, direction_id: asset_id.slice(0, 2), width: 320, height: 320, format: 'PNG', sample_role: asset_id.endsWith('0') ? 'hero' : null })) };
  for (const row of plan.assets) {
    const aid = row.asset_id, attemptId = 'ATT-' + aid;
    state.attempts.push({ asset_id: aid, logical_asset_id: aid, attempt_id: attemptId, ordinal: 1, producer_id: 'creator', status: 'candidate', image }); state.selected_candidates[aid] = attemptId;
    state.reviews[aid] = { attempt_id: attemptId, passed: aid !== 'D1-1', image, reviewer_id: aid === 'D1-0' ? 'independent' : 'creator', errors: aid === 'D1-1' ? ['产品边缘缺失，需要修复'] : [] };
  }
  state.attempts.push({ asset_id: 'D1-1', logical_asset_id: 'D1-1', attempt_id: 'ATT-D1-1-failed', ordinal: 2, status: 'failed' });
  const data = { status: 'partial', project_id: 'fixture', created_at: new Date().toISOString(), approval: state.approvals.production, assets: [{ asset_id: 'D1-0', ...image }], support_files: [], unfinished_assets: [{ asset_id: 'D1-1', reason: '产品边缘缺失；额度已用完' }], set_qa_status: 'not_certified_by_partial_export' };
  const manifestBytes = Buffer.from(JSON.stringify(data)); await fs.writeFile(path.join(root, 'outputs/r1/delivery_manifest.json'), manifestBytes);
  state.partial_delivery = { path: 'outputs/r1/delivery_manifest.json', sha256: hash(manifestBytes) };
  const snapshot = { state, controls: { policy: { commercial_workflow: { version: 1, grade: 'B' } }, plan } };
  const controller = { root: () => root, snapshot: async () => snapshot };
  require('../desktop/max-controller.cjs').createMaxController = () => controller;
  const saved = path.join(profile, 'saved'); await fs.mkdir(saved);
  const shellCalls = [], actions = [];
  const services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders: {}, web: {}, credentials: {}, window: null, dialog: { showOpenDialog: async (_window, options) => { assert.equal(options.title, '保存交付包到文件夹'); return { canceled: false, filePaths: [saved] }; } }, shell: { openPath: async directory => { shellCalls.push(directory); return ''; } } });
  ipcMain.handle('qa:call', async (_event, action, input) => {
    actions.push(action);
    try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; }
  });
  const run = { id: 'fixture', status: 'blocked', settings: { grade: 'B' }, assets: assetProgress(snapshot).filter(a => a.sha256), assetTasks: assetProgress(snapshot), sampleAssetIds: ['D1-0', 'D2-0', 'D3-0'], coordinator: { reviewedAssets: 1 }, deliveryInfo: await require('../desktop/delivery-package.cjs').createDeliveryPackage(controller).summary('fixture') };
  const project = { id: 'fixture', assets: run.assets.map(a => ({ id: 'skill-' + a.attemptId, url: 'data:image/png;base64,' + png.toString('base64') })) };
  await fs.writeFile(path.join(output, 'preload.cjs'), `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:call',action,input)}});`);
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import RunDeliverables from '/src/components/RunDeliverables.tsx';import CoordinatorQuestions from '/src/components/CoordinatorQuestions.tsx';import '/src/styles.css';import '/src/components/Skills.css';
    const fixture=${JSON.stringify(run)},project=${JSON.stringify(project)};function App(){const[mode,setMode]=useState('delivery');return <main style={{maxWidth:1000,margin:'30px auto',fontFamily:'system-ui',color:'#243145',height:'calc(100vh - 60px)',overflow:'auto'}}><h2>M2 / M3 本地界面验收 · 合成测试资料</h2><button onClick={()=>setMode(mode==='delivery'?'samples':'delivery')}>切换验收场景</button>{mode==='delivery'?<RunDeliverables run={fixture} busy={false} onPartial={()=>{}} onProbe={asset=>{window.__probe=asset}}/>:<CoordinatorQuestions project={project} models={[]} run={{...fixture,status:'waiting',waiting:{kind:'direction',version:'fixture'}}}/>}</main>};createRoot(document.getElementById('root')).render(<App/>);`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5216, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1300, height: 1100, show: false, webPreferences: { preload: path.join(output, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  win.webContents.on('render-process-gone', (_event, detail) => { console.error(detail); app.exit(1); });
  await win.loadURL('http://127.0.0.1:5216/build-cache/agent-workflow-smoke/index.html');
  await waitFor('document.body.innerText.includes("部分交付")');
  assert.match(await evaluate('document.body.innerText'), /额度已用完/);
  await screenshot('delivery.png');
  await evaluate('Array.from(document.querySelectorAll("summary")).find(s=>s.textContent==="验证这张图的输出规格").click()');
  await click('为 D1-1 授权试做并追加 1 次');
  assert.equal(await evaluate('window.__probe.assetId'), 'D1-1'); assert.equal(await evaluate('window.__probe.probeVersion'), run.assetTasks.find(a => a.assetId === 'D1-1').probeVersion);
  await click('另存交付包'); await waitFor('document.body.innerText.includes("已保存 1 张")');
  const exported = (await fs.readdir(saved)).filter(name => name.startsWith('Twin-Stars-')); assert.equal(exported.length, 1);
  const portable = JSON.parse(await fs.readFile(path.join(saved, exported[0], 'delivery-manifest.json'), 'utf8')); assert.equal(portable.status, 'partial');
  await click('打开交付文件夹'); await waitFor('!document.querySelector(".run-delivery-summary button").disabled'); assert.equal(shellCalls.length, 1);
  await click('切换验收场景'); await waitFor('document.querySelectorAll(".cq-direction").length === 3');
  assert.equal(await evaluate('document.querySelectorAll(".cq-direction img").length'), 3);
  await evaluate('document.querySelectorAll(".cq-direction")[1].click()');
  await waitFor('Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="确认 D2 并制作整套" && !b.disabled)');
  await click('查看 D2-0 原图'); await waitFor('!!document.querySelector(".run-image-backdrop img")');
  await click('100% 尺寸'); assert.equal(await evaluate('document.querySelector(".run-image-backdrop img").className'), 'actual-size');
  await screenshot('sample-preview.png');
  await click('关闭原图');
  await screenshot('samples.png');
  assert.equal(actions.some(a => ['runs.start', 'runs.confirm', 'runs.resume'].includes(a)), false);
  const report = { passed: true, simulated: true, paidCalls: 0, checks: ['asset statuses and budget', 'explicit specification probe button', 'partial export via native IPC dispatch', 'actual file hash validation', 'three sample choices', 'original pixels and 100% zoom'], actions, exported: path.join(saved, exported[0]) };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
  clearTimeout(timer); win.destroy(); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); clearTimeout(timer); win?.destroy(); await server?.close(); app.exit(1); });
