// Actual workflow components with isolated service fixtures; no API or user profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/intake-checkpoint-ui-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
let win, server;
const errors = [], delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = source => win.webContents.executeJavaScript(source);
async function wait(source) {
  for (let n = 0; n < 200; n++) { if (await evaluate(source)) return; await delay(50); }
  throw new Error('UI timeout: ' + source);
}
const fixture = `import React from 'react';import {createRoot} from 'react-dom/client';
import SkillRunPanel from '/src/components/SkillRunPanel.tsx';import {makeProject} from '/src/data.ts';
import '/src/styles.css';import '/src/apple-ui.css';import '/src/components/ProjectCoordinator.css';
const project={...makeProject('资料补读验收','fine',false),skillRunId:'qa-recovery',assets:[]};
window.qaCalls=[];
const run={id:'qa-recovery',status:'blocked',label:'需要补读资料',attempts:0,assets:[],evidence:null,stepMode:'auto',
 error:'部分资料尚未读完，已保存成功内容。点击“补读未完成资料”仅处理未完成部分。',
 activity:{completedCalls:138,model:{name:'测试分析模型',stage:'failed'}},
 stages:[{key:'intake',title:'读取本地资料',status:'blocked',next:'补读未完成资料后锁定产品与图需'}],
 coverage:[{file:'培训资料/产品培训.pptx',analyzed:41,total:42,readError:true,warnings:['产品培训 第 12 页：HTTP 524 · 服务商网关响应超时']},
 {file:'需求文档/套图与 A+ 图需.xlsx',analyzed:0,total:0,readError:true,warnings:['尚未解析']}]};
window.studioDesktop={services:{onEvent:()=>()=>{},call:async(action)=>{window.qaCalls.push(action);if(action==='runs.resume'){run.status='running';run.workerActive=true;run.error='';run.label='补读产品培训 第 12 页';run.activity.model={name:'测试分析模型',stage:'requesting',startedAt:new Date().toISOString()};run.activity.reading={folderName:'BRBCJ22',completed:138,total:140,completedFiles:17,totalFiles:19,file:'产品培训.pptx',fragment:1,fragments:42,textPart:{completed:1,total:4,index:2}};}return {ok:true,data:{...run}};}}};
createRoot(document.getElementById('root')).render(<SkillRunPanel project={project} models={[]} onChange={()=>{}}/>);`;
const timer = setTimeout(() => { console.error('Recovery UI timed out'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'fixture.tsx'), fixture);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, plugins: [react(), { name: 'recovery-fixture', configureServer(vite) {
    vite.middlewares.use('/recovery-ui', async (_request, response) => {
      response.setHeader('Content-Type', 'text/html');
      response.end(await vite.transformIndexHtml('/recovery-ui', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><style>body{margin:0;padding:24px;background:#f5f7fb}#root{max-width:850px;margin:auto}.skill-run{padding:24px;background:white;border:1px solid #dce2ec;border-radius:16px}</style><script type="module" src="/build-cache/intake-checkpoint-ui-smoke/fixture.tsx"></script></html>'));
    });
  }}], cacheDir: path.join(output, 'vite-cache'), optimizeDeps: { entries: ['build-cache/intake-checkpoint-ui-smoke/fixture.tsx'] }, server: { host: '127.0.0.1', port: 0, watch: null } });
  await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1000, height: 1000, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) }));
  win.webContents.on('console-message', event => { if (event.level === 'error' && !/WebSocket|vite.*connect|ERR_BLOCKED_BY_CLIENT/.test(event.message)) errors.push(event.message); });
  await win.loadURL(origin + '/recovery-ui');
  await wait(`document.body.innerText.includes('补读未完成资料') && !!document.querySelector('.skill-actions')`);
  const text = await evaluate('document.body.innerText');
  assert(text.includes('已读 41/42 个片段') && text.includes('尚未解析') && text.includes('2 个文件未完成'));
  assert(!text.includes('0/0'));
  assert(await evaluate(`[...document.querySelectorAll('details')].some(d=>d.open&&d.innerText.includes('资料读取覆盖记录'))`));
  await fs.writeFile(path.join(output, 'recovery.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='补读未完成资料').click()`);
  await wait(`document.body.innerText.includes('已读取 138 / 140 个资料片段')`);
  assert.deepEqual(await evaluate('window.qaCalls.filter(a=>a!=="runs.get")'), ['runs.resume']);
  assert((await evaluate('document.body.innerText')).includes('已完成 138 次分析调用'));
  await fs.writeFile(path.join(output, 'resumed-subparts.png'), (await win.webContents.capturePage()).toPNG());
  assert((await evaluate('document.body.innerText')).includes('17 / 19 个文件已读完'));
  assert((await evaluate('document.body.innerText')).includes('已保存 1 / 4 个文字子段'));
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, realApiCalls: 0, checks: ['visible failure locator', 'zero fragments shown as unread', 'coverage expanded on failure', 'resume button sends runs.resume only', '138 of 140 retained on resume','17 of 19 files completed','text subpart progress visible', 'saved completion count retained'], errors }, null, 2));
  clearTimeout(timer); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); await fs.writeFile(path.join(output, 'failure.txt'), error.stack); clearTimeout(timer); await server?.close(); app.exit(1); });
