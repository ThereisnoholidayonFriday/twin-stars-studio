// Real hidden Electron utility process + React/IPC + pinned Python.
// Only synthetic references and an injected model transport; no network model calls.
const { app, BrowserWindow, ipcMain, utilityProcess } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { atomic, read } = require('../desktop/service-storage.cjs');
const output = path.resolve('build-cache/agent-operations-smoke'), profile = path.join(output, 'profile-' + Date.now());
app.setPath('userData', profile); app.disableHardwareAcceleration();
let win, server, services, child, gateRelease, gateStarted;
let hold = false, calls = 0;
const timer = setTimeout(() => { console.error('operations smoke timeout'); app.exit(1); }, 120000);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code) { for (let i = 0; i < 250; i++) { if (await evaluate(code)) return; await delay(100); } throw new Error('UI timeout: ' + code); }
const click = text => evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`);
async function screenshot(name) { await delay(300); await fs.writeFile(path.join(output, name), (await win.webContents.capturePage()).toPNG()); }
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const module = require('../desktop/studio-models.cjs'), original = module.createStudioModels;
  const receivedPrompts = [];
  module.createStudioModels = (credentials, _forward, ledger) => original(credentials, async (input, _fetch, _signal, progress) => {
    assert.equal(input.action, 'chat', 'smoke must never submit image generation'); calls++;
    const prompt = input.messages.at(-1).content; receivedPrompts.push(prompt);
    progress?.({ stage: 'requesting' });
    if (hold) { gateStarted(); await new Promise(resolve => { gateRelease = resolve; }); hold = false; }
    return { ok: true, text: prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document', brief_defaults: { product_name: '合成验收方块' } }) : '合成图是纯色方块。仅用于软件验收，无商业质量结论。', usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 } };
  }, ledger);
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders: {}, web: { tool: () => { throw new Error('No live web in this smoke'); } }, credentials: { list: async () => [] }, notify: () => {},
    runnerFactory: options => require('../desktop/agent-process.cjs').createAgentProcess({ ...options, spawn: () => (child = utilityProcess.fork(path.resolve('desktop/agent-worker.cjs'), [], { serviceName: 'Twin Stars Agent acceptance', stdio: 'ignore' })) }),
  });
  await services.recover();
  assert.equal((await services.call('runtime.status')).state, 'running');
  assert.notEqual(child.pid, process.pid);
  const png = await require('sharp')({ create: { width: 64, height: 64, channels: 3, background: '#709ab5' } }).png().toBuffer();
  const project = { id: 'operations', brand: '验收品牌', brandProfileId: 'brand-a', category: 'set', assets: [{ id: 'ref', name: '合成方块', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [], messages: [], nodes: [], memory: { version: 1, enabled: true, entries: [{ id: 'fixed', text: '保持方块轮廓', updatedAt: new Date().toISOString() }] } };
  ipcMain.handle('qa:call', async (_event, action, input) => { try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; } });
  await fs.writeFile(path.join(output, 'preload.cjs'), `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:call',action,input)}});`);
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `import React,{useState}from'react';import{createRoot}from'react-dom/client';import BrandMemory from'/src/components/BrandMemory.tsx';import RunUsage from'/src/components/RunUsage.tsx';import RuntimeDiagnostics from'/src/components/RuntimeDiagnostics.tsx';import'/src/styles.css';import'/src/components/Skills.css';import'/src/components/ProjectMemoryDialog.css';const project=${JSON.stringify(project)};function App(){const[brand,setBrand]=useState('brand-a'),[run,setRun]=useState('');window.setTestRun=setRun;return <main style={{maxWidth:900,margin:'28px auto',height:'calc(100vh - 56px)',overflow:'auto'}}><h2>M4 / M5 本地验收 · 合成资料</h2><RuntimeDiagnostics project={project} models={[]}/><button onClick={()=>setBrand(brand==='brand-a'?'brand-b':'brand-a')}>切换品牌</button><BrandMemory key={brand} project={{...project,brandProfileId:brand}}/>{run&&<RunUsage runId={run}/>}</main>};createRoot(document.getElementById('root')).render(<App/>);`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5217, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1200, height: 1000, show: false, webPreferences: { preload: path.join(output, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  await win.loadURL('http://127.0.0.1:5217/build-cache/agent-operations-smoke/index.html');
  await waitFor('document.body.innerText.includes("立即保存品牌反馈")');
  await evaluate(`document.querySelector('summary').click();const textarea=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,'保留自然木纹');textarea.dispatchEvent(new Event('input',{bubbles:true}));const input=document.querySelector('section input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'原木产品主图');input.dispatchEvent(new Event('input',{bubbles:true}));`);
  await waitFor('!Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="立即保存品牌反馈").disabled');
  await click('立即保存品牌反馈'); await waitFor('document.body.innerText.includes("偏好：保留自然木纹")');
  await click('切换品牌'); await waitFor('!document.body.innerText.includes("偏好：保留自然木纹")');
  await click('切换品牌'); await waitFor('document.body.innerText.includes("偏好：保留自然木纹")');
  const model = { id: 'mock', modelId: 'synthetic', name: '验收模型', baseUrl: 'https://example.invalid', capabilities: ['vision'], category: 'chat' };
  const input = { coordinator: true, project, models: [model], settings: { analysisModelId: 'mock', visionModelId: 'mock' }, prompt: '读取合成验收资料' };
  const run = await services.runner.start(input); await services.runner.whenIdle(run.id);
  const result = await services.runner.get(run.id); assert.equal(result.waiting?.kind, 'options', result.error);
  const context = await read(path.join(services.runner.root(run.id), 'inputs/memory-context.json'));
  assert.equal(context.project[0].content, '保持方块轮廓'); assert.equal(context.brand[0].content, '保留自然木纹');
  assert(receivedPrompts.some(prompt => prompt.includes('保留自然木纹')));
  await evaluate(`window.setTestRun(${JSON.stringify(run.id)})`);
  await waitFor('document.body.innerText.includes("调用与用量")');
  await evaluate(`Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='调用与用量').click()`);
  await waitFor('document.body.innerText.includes("已返回总 Token：60")');
  await screenshot('memory-and-usage.png');
  await click('停用此反馈'); await waitFor('!document.body.innerText.includes("偏好：保留自然木纹")');
  assert.deepEqual(await services.call('memory.query', { project }), []);
  // Kill an actual utility process during a pending model callback. Main stays live.
  hold = true; const started = new Promise(resolve => { gateStarted = resolve; });
  const interrupted = await services.runner.start({ ...input, project: { ...project, id: 'interrupted' } });
  await started;
  const oldPid = child.pid, exited = new Promise(resolve => child.once('exit', resolve)); child.kill(); await exited;
  assert.equal((await services.call('runtime.status')).state, 'exited');
  gateRelease(); await delay(100);
  const saved = await services.call('runs.get', { id: interrupted.id });
  assert.equal(saved.id, interrupted.id); assert.equal(saved.status, 'blocked'); assert.notEqual(child.pid, oldPid);
  await services.call('runs.resume', { id: interrupted.id }); await services.runner.whenIdle(interrupted.id);
  assert.equal((await services.runner.get(interrupted.id)).waiting?.kind, 'options');
  assert.equal((await services.call('runs.usage', { id: interrupted.id })).total, 3);
  await services.close();
  const report = { passed: true, simulatedProviders: true, paidCalls: 0, mockedTextCalls: calls, checks: ['Electron utilityProcess is separate from main', 'real IPC and callback text progress', 'pinned Python intake checkpoint', 'brand feedback write/read/invalidate through UI', 'brand isolation', 'project and brand memories in actual agent inputs', 'usage table with actual mock transport tokens', 'worker killed during model call; main stays responsive', 'explicit resume in a new worker with durable ledger', 'graceful process shutdown'] };
  await atomic(path.join(output, 'report.json'), report); console.log(JSON.stringify(report));
  clearTimeout(timer); win.destroy(); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); clearTimeout(timer); win?.destroy(); gateRelease?.(); await services?.close().catch(() => {}); await server?.close(); app.exit(1); });
