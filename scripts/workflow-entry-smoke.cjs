// Actual Workbench send -> Agent task -> utilityProcess -> authoritative option card.
// Uses isolated storage and local model responses; no provider requests or user profile access.
const { app, BrowserWindow, ipcMain, session, utilityProcess } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/workflow-entry-smoke', String(Date.now())), profile = path.join(output, 'profile');
app.setPath('userData', profile); app.disableHardwareAcceleration();
let services, folders, server, win, child; const calls = [], modelCalls = [], errors = [], checks = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const run = code => win.webContents.executeJavaScript(code);
async function waitFor(code) { for (let i = 0; i < 250; i++) { if (await run(`Boolean(${code})`)) return; await delay(100); } throw Error('Timeout: ' + code + '; ' + JSON.stringify(await run('window.qaNotices'))); }
const timer = setTimeout(() => { console.error('Workflow entry smoke timeout'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true }); const source = path.join(output, 'materials'); await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'requirements.txt'), '合成测试资料：户外伞，保留产品结构。计划主图、细节、生活场景各一张。');
  await require('sharp')({ create: { width: 40, height: 40, channels: 3, background: '#778ca2' } }).png().toFile(path.join(source, '产品图.png'));
  folders = require('../desktop/folder-reader.cjs').createFolderReader(profile);
  const projectId = 'workflow-entry-test', folder = await folders.grant(source, projectId);
  const module = require('../desktop/studio-models.cjs'), original = module.createStudioModels;
  module.createStudioModels = (credentials, _transport, ledger, guard) => original(credentials, async input => {
    assert.equal(input.action, 'chat', 'No image generation is authorized in this test');
    const prompt = input.messages.at(-1).content; modelCalls.push({ action: input.action, grade: prompt.includes('仅根据资料读取等级') });
    return { ok: true, text: prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document', brief_defaults: { product_name: '合成户外伞' } }) : '合成测试资料要求三张图，保留产品结构。', usage: { input_tokens: 10, output_tokens: 10 } };
  }, ledger, guard);
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders, credentials: { list: async () => [] }, web: { tool: async () => { throw Error('Network forbidden in fixture'); } }, notify: event => { if (win && !win.isDestroyed()) win.webContents.send('fixture:event', event); },
    runnerFactory: options => require('../desktop/agent-process.cjs').createAgentProcess({ ...options, spawn: () => (child = utilityProcess.fork(path.resolve('desktop/agent-worker.cjs'), [], { serviceName: 'Workflow entry verification', stdio: 'ignore' })) }),
  });
  ipcMain.handle('fixture:call', async (_event, action, input) => {
    calls.push({ action, kind: input?.kind });
    try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; }
  });
  const preload = path.join(output, 'preload.cjs');
  await fs.writeFile(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('fixture:call',action,input),onEvent:fn=>{const listener=(_e,event)=>fn(event);ipcRenderer.on('fixture:event',listener);return()=>ipcRenderer.removeListener('fixture:event',listener)}}});`);
  await fs.writeFile(path.join(output, 'index.html'), '<meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import Workbench from'/src/components/Workbench';import{ConfirmationProvider}from'/src/components/LifecycleControls';import{makeProject}from'/src/data';import{initializeBrowserAppearance}from'/src/browserAppearance';import'/src/styles.css';import'/src/apple-ui.css';import'/src/browser-ios.css';import'/src/browser-ios-surfaces.css';
initializeBrowserAppearance();
const leader={id:'explicit-leader',name:'指定主导',modelId:'synthetic',baseUrl:'https://offline.invalid',provider:'fixture',protocol:'openai',status:'unverified',capabilities:['text','vision','image','edit'],category:'reasoning',concurrency:1};
const other={...leader,id:'default-leader',name:'原默认成员'};
const p={...makeProject('户外伞 · 实际入口验收'),id:${JSON.stringify(projectId)},kind:'chat',skillBinding:undefined,assets:[],documents:[],requirements:[],linkedFolders:[${JSON.stringify(folder)}],linkedFolder:undefined,participantModelIds:[other.id,leader.id],activeChatModelId:other.id,generationModelId:other.id,
messages:[{id:'previous-answer',role:'assistant',time:new Date().toISOString(),text:${JSON.stringify('### 先定主线\n\n保留 **产品结构**。' + '宽屏下需要保持合适的阅读宽度，并让长段落自然换行。'.repeat(60) + '\n\n| 方向 | 方案 |\n| --- | --- |\n| A | 明亮庭院 |\n| B | 泳池场景 |')}}],composerDraft:[{type:'member',id:leader.id,label:leader.name},{type:'text',text:${JSON.stringify(process.env.STUDIO_ENTRY_SMOKE_REQUEST || '你来主导')}}]};
window.qaNotices=[];
function App(){const[project,setProject]=useState(p);window.qaProject=project;return <ConfirmationProvider><div className="studio-shell apple-ui" style={{height:'100vh',display:'block'}}><Workbench project={project} models={[other,leader]} personas={[]} onChange={patch=>setProject(old=>({...old,...patch}))} onCanvas={()=>{}} onEdit={()=>{}} onAngle={()=>{}} onNotify={text=>window.qaNotices.push(text)} onSettings={()=>{}}/></div></ConfirmationProvider>};createRoot(document.getElementById('root')).render(<App/>);
`);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), cacheDir: path.join(output, '.vite'), optimizeDeps: { entries: [path.join(output, 'entry.tsx')] }, server: { host: '127.0.0.1', port: 0 } }); await server.listen();
  const origin = server.resolvedUrls.local[0];
  session.defaultSession.webRequest.onBeforeRequest((request, callback) => callback({ cancel: /^https?:/.test(request.url) && !request.url.startsWith(origin) }));
  win = new BrowserWindow({ show: false, width: 1920, height: 1100, webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); });
  await win.loadURL(origin + path.relative(process.cwd(), path.join(output, 'index.html')).replaceAll('\\', '/'));
  await waitFor('document.querySelector(".wb-send") && !document.querySelector(".wb-send").disabled');
  assert.equal(await run('document.querySelector(".wb-link-folder")'), null);
  assert.equal(await run('[...document.querySelectorAll(".wb-task-selector button")].some(button => button.textContent.includes("完整流程"))'), false);
  assert.equal(await run('document.querySelector(".project-task-timeline")'), null);
  const composerHeight = await run('document.querySelector(".wb-composer").getBoundingClientRect().height');
  assert(composerHeight <= 170, 'Collapsed composer should fit within 170px: ' + composerHeight);
  checks.push('Compact composer has no folder chip, duplicate task journal or separate workflow mode');
  assert.equal(await run('document.querySelectorAll(".message-markdown table").length'), 1);
  assert.equal(await run('document.querySelectorAll(".message-markdown strong").length'), 1);
  const width = await run('document.querySelector(".message-markdown").getBoundingClientRect().width'); assert(width >= 800 && width <= 1010, 'Long answer must use the reading column instead of the whole screen: ' + width);
  checks.push('Historical model reply renders Markdown and stays within reading width');
  await fs.writeFile(path.join(output, 'before-send.png'), (await win.webContents.capturePage()).toPNG());
  await run('document.querySelector(".wb-send").click();document.querySelector(".wb-send").click()');
  await waitFor('document.querySelector(".cq-options-form")');
  const project = await run('window.qaProject'); const actual = await services.runner.get(project.skillRunId);
  assert.equal(actual.waiting.kind, 'options', actual.error); assert.equal(actual.settings.analysisModelId, 'explicit-leader');
  assert.equal(calls.filter(c => c.action === 'tasks.submit' && c.kind === 'max').length, 1);
  assert.equal(calls.filter(c => c.action === 'tasks.submit' && c.kind === 'chat').length, 0);
  assert.equal(actual.coverage[0].analyzed, actual.coverage[0].total); assert(actual.coverage[0].total > 0);
  assert.equal(project.messages[0].id, 'previous-answer'); assert.notEqual(child.pid, process.pid);
  assert.equal(await run('document.querySelectorAll(".cq-options-form fieldset").length'), 3);
  checks.push('The reported @ member + 你来主导 sends exactly one Max task through the real worker and preserves the chosen leader and history');
  checks.push('Real source coverage completes and the actual options card contains at most three questions');
  await run('document.querySelector(".project-agent-message").scrollIntoView({block:"start"})'); await delay(250);
  await fs.writeFile(path.join(output, 'actual-options.png'), (await win.webContents.capturePage()).toPNG());
  await run('document.querySelector(".cq-options-form .button.primary").click()');
  await waitFor('document.querySelector(".option-confirmed-summary")');
  assert.equal(calls.filter(c => c.action === 'runs.confirm').length, 0); assert.equal((await services.runner.get(actual.id)).waiting.kind, 'options');
  checks.push('First question batch does not confirm the whole workflow or generate images');
  await run('if (!document.querySelector(".browser-project-rail")) document.querySelector("[aria-label=项目资料与成员]").click()');
  await waitFor('document.querySelector(".browser-project-rail")');
  await run('[...document.querySelectorAll(".browser-project-rail button")].find(b=>b.textContent.includes("全部项目素材")).click()');
  await waitFor('document.querySelector(".project-materials-dialog[open]")');
  assert.equal(await run('document.querySelector(".project-materials-dialog .lf-library")'), null);
  assert.equal(await run('document.querySelectorAll("[aria-label=资料分类] [role=tab]").length'), 5);
  await run('[...document.querySelectorAll("[aria-label=资料分类] button")].find(b=>b.textContent.startsWith("图需")).click()');
  await waitFor('document.querySelector(".project-materials-documents").textContent.includes("requirements.txt")');
  assert.equal(await run('document.querySelectorAll(".project-materials-grid article").length'), 0);
  await run('[...document.querySelectorAll("[aria-label=资料分类] button")].find(b=>b.textContent.startsWith("产品")).click()');
  await waitFor('document.querySelector(".project-materials-grid").textContent.includes("产品图.png")');
  await fs.writeFile(path.join(output, 'classified-materials.png'), (await win.webContents.capturePage()).toPNG());
  await run('document.querySelector("[aria-label=返回项目]").click()');
  await run('[...document.querySelectorAll(".browser-project-rail button")].find(b=>b.textContent.includes("项目设置")).click()');
  await waitFor('document.querySelector(".wb-modal-actions")');
  assert.equal(await run('document.querySelector(".wb-size-row")'), null);
  await fs.writeFile(path.join(output, 'document-size-options.png'), (await win.webContents.capturePage()).toPNG());
  await run('[...document.querySelectorAll(".wb-modal-actions button")].find(b=>b.textContent.includes("取消")).click()');
  checks.push('Linked product and requirement materials classify locally; import-copy section and default size controls are absent');
  assert.equal(errors.length, 0, errors.join('\n'));
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, calls: calls.map(c => c.kind ? c : { action: c.action }), modelCalls, realUtilityProcess: true, paidCalls: 0, installedProfileTouched: false, answerWidth: width, errors }, null, 2));
  console.log(JSON.stringify({ ok: true, report: path.join(output, 'report.json'), checks }));
}).then(async () => { await services?.close(); await folders?.close(); win?.destroy(); await server?.close(); clearTimeout(timer); app.exit(0); }).catch(async error => { console.error(error.stack); await fs.writeFile(path.join(output, 'failure.json'), JSON.stringify({ error: error.stack, errors, calls }, null, 2)).catch(() => {}); await services?.close().catch(() => {}); await folders?.close().catch(() => {}); win?.destroy(); await server?.close(); clearTimeout(timer); app.exit(1); });
