// Real Electron UI, folder parsing and IndexedDB. Synthetic local files and mock
// model transport only; no paid calls, live project data, installation or release.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const output = path.resolve('build-cache/project-folder-import-smoke');
const profile = path.join(output, 'profile-' + Date.now());
app.setPath('userData', profile); app.disableHardwareAcceleration();
let win, server, services, folders;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = code => win.webContents.executeJavaScript(code);
async function waitFor(code) { for (let i = 0; i < 350; i++) { if (await evaluate(code)) return; await delay(100); } throw new Error('UI timeout: ' + code); }
const click = label => evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)} && !button.disabled).click()`);
const timer = setTimeout(() => { console.error('folder import smoke timeout'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const input = path.join(profile, 'synthetic-input'); await fs.mkdir(path.join(input, 'nested'), { recursive: true });
  const source = '合成需求正文。'.repeat(2500) + 'TAIL-FACT-830';
  await fs.writeFile(path.join(input, 'nested', '需求.txt'), source);
  const product = await require('sharp')({ create: { width: 3000, height: 1500, channels: 4, background: '#6688aaaa' } }).png().toBuffer();
  await fs.writeFile(path.join(input, '产品.png'), product);
  folders = require('../desktop/folder-reader.cjs').createFolderReader(profile);
  const linked = await folders.grant(input, 'folder-import');
  const prompts = [];
  require('../desktop/studio-models.cjs').createStudioModels = () => ({
    summarize: async (_model, notes) => JSON.stringify(notes),
    text: async (_model, prompt) => { prompts.push(prompt); return prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'missing' }) : '实际读取合成资料，仅用于软件验收。'; },
    call: async () => { throw new Error('Image generation is not authorized in this smoke'); },
  });
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders, web: {}, credentials: { list: async () => [] }, shell: {}, dialog: {}, notify: event => win?.webContents.send('qa:event', event) });
  ipcMain.handle('qa:call', async (_event, action, input) => { try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; } });
  await fs.writeFile(path.join(output, 'preload.cjs'), `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:call',action,input),onEvent:listener=>{const handle=(_event,value)=>listener(value);ipcRenderer.on('qa:event',handle);return()=>ipcRenderer.removeListener('qa:event',handle)}},folder:{manage:async()=>({ok:true,state:'ready',total:2})}});`);
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
    import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';
    import ProjectCoordinator from '/src/components/ProjectCoordinator.tsx';
    import WorkbenchImageControls from '/src/components/WorkbenchImageControls.tsx';
    import{CanvasOutputSettings}from'/src/components/CanvasFields.tsx';
    import{makeProject,initialState}from'/src/data.ts';import{saveWorkspace,loadWorkspace}from'/src/storage.ts';
    import'/src/styles.css';import'/src/components/Skills.css';
    const base={provider:'QA',baseUrl:'https://qa.invalid/v1',status:'unverified',concurrency:1};
    const models=[{...base,id:'reader',name:'合成资料读取',modelId:'mock',category:'reasoning',capabilities:['text','vision']},{...base,id:'image',name:'合成图片模型',modelId:'mock-image',category:'image',capabilities:['image','edit']}];
    async function boot(){const saved=await loadWorkspace();const initial=saved?.projects[0]||{...makeProject('文件夹提取验收','set'),id:'folder-import',kind:'decision',linkedFolders:[${JSON.stringify(linked)}],documents:[],assets:[],participantModelIds:['reader','image']};
    function App(){const[project,setProject]=useState(initial);const[image,setImage]=useState({enabled:true,ratio:'auto',resolution:'2K',count:1});const[canvas,setCanvas]=useState({sizeMode:'auto',ratio:'1:1',width:1024,height:1024,resolution:'2K',count:1});window.qaProject=project;
    useEffect(()=>{window.qaSaved=saveWorkspace({...initialState(),projects:[project],models})},[project]);
    return <main style={{maxWidth:920,margin:'28px auto'}}><h2>项目资料与 Auto 本机验收</h2><ProjectCoordinator project={project} models={models} onChange={patch=>setProject(old=>({...old,...patch}))} onBusyChange={()=>{}}/><WorkbenchImageControls value={image} onChange={setImage} disabled={false}/><CanvasOutputSettings value={canvas} onChange={patch=>setCanvas(old=>({...old,...patch}))}/></main>};createRoot(document.getElementById('root')).render(<App/>)}boot();
  `);
  const { createServer } = await import('vite'); server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 5226, strictPort: true } }); await server.listen();
  win = new BrowserWindow({ width: 1240, height: 1080, show: false, webPreferences: { preload: path.join(output, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  await win.loadURL('http://127.0.0.1:5226/build-cache/project-folder-import-smoke/index.html?qa=folder-import');
  await waitFor('!!window.qaProject');
  await evaluate('document.querySelector("[aria-label=项目总管]").click()');
  await waitFor('!!document.querySelector(".project-resources-button")');
  await evaluate('document.querySelector(".project-resources-button").click()');
  await waitFor('document.querySelector(".resource-dialog")?.open');
  await click('提取全部资料到项目');
  await waitFor('document.querySelector(".resource-dialog")?.innerText.includes("已保存 2 份资料、1 张图片")');
  assert.equal(prompts.length, 0, 'local extraction must not call a model');
  assert.equal(await evaluate('window.qaProject.documents.find(item=>item.name==="需求.txt").content.endsWith("TAIL-FACT-830")'), true);
  assert.equal(await evaluate('window.qaProject.assets[0].width'), 3000);
  assert.equal(await evaluate(`(async()=>{const{readLocalFile}=await import('/src/localLibrary.ts');return(await(await readLocalFile(window.qaProject.documents.find(item=>item.name==='需求.txt').storageKey)).text()).endsWith('TAIL-FACT-830')})()`), true);
  await click('提取全部资料到项目');
  await waitFor('document.querySelector(".resource-dialog")?.innerText.includes("2 份未变化")');
  assert.equal(await evaluate('window.qaProject.assets.length'), 1);
  await fs.writeFile(path.join(output, 'extracted-project.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate('window.qaSaved'); await win.reload(); await waitFor('window.qaProject?.documents.length===2');
  assert.equal(await evaluate('window.qaProject.assets[0].url.startsWith("data:image/")'), true);
  await fs.writeFile(path.join(input, '启动前新增.txt'), 'AUTO-IMPORTED-BEFORE-START');
  await evaluate('document.querySelector("[aria-label=项目总管]").click()');
  await evaluate(`(()=>{const input=document.querySelector('.coordinator-start textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'根据关联资料制作合成验收主图');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor('!document.querySelector(".coordinator-start button").disabled'); await click('交给总管并读取资料');
  await waitFor('!!window.qaProject.skillRunId');
  const runId = await evaluate('window.qaProject.skillRunId'); await services.runner.whenIdle(runId);
  const run = await services.runner.get(runId); assert.equal(run.waiting?.kind, 'options', run.error);
  assert.equal(await evaluate('window.qaProject.documents.some(item=>item.content==="AUTO-IMPORTED-BEFORE-START")'), true);
  assert.equal(prompts.filter(prompt => prompt.includes('检查实际图片')).length, 1, 'folder copies should not be analyzed twice');
  assert.equal(prompts.filter(prompt => prompt.includes('查看真实产品/场景参考')).length, 0);
  await evaluate('document.querySelector("[aria-label=项目总管]").click()'); await waitFor('!document.querySelector(".coordinator-overlay").hidden');
  await fs.writeFile(path.join(output, 'coordinator-after-import.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate('document.querySelector("[aria-label=关闭项目总管]").click()');
  await evaluate('document.querySelector("[aria-label=图片生成参数]").click()');
  await waitFor('!!document.querySelector(".wb-auto-size-guide")');
  assert.match(await evaluate('document.querySelector(".wb-auto-size-guide").textContent'), /第一张参考图/);
  await fs.writeFile(path.join(output, 'auto-size-settings.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate('document.querySelector("[aria-label=关闭生成设置]").click();document.querySelector("[aria-label=输出设置]").click()');
  await waitFor('!!document.querySelector(".cf-auto-size-guide")');
  assert.match(await evaluate('document.querySelector(".cf-auto-size-guide").textContent'), /模型根据提示词决定画幅/);
  await fs.writeFile(path.join(output, 'canvas-auto-settings.png'), (await win.webContents.capturePage()).toPNG());
  const report = { passed: true, paidCalls: 0, mockTextCalls: prompts.length, checks: ['real folder and complete text extraction', 'original stored in IndexedDB', 'full resolution imported image', 'repeat extraction deduplicated', 'reload preserves project and originals', 'coordinator automatically imports newly added files before starting', 'runner consumes folder evidence once', 'workbench and canvas display all three Auto rules'] };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
  clearTimeout(timer); win.destroy(); await services.close(); await folders.close(); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); await fs.writeFile(path.join(output, 'error.txt'), error.stack).catch(()=>{}); clearTimeout(timer); win?.destroy(); await services?.close().catch(()=>{}); await folders?.close().catch(()=>{}); await server?.close(); app.exit(1); });
