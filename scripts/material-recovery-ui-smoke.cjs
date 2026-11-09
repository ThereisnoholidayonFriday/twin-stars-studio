// Actual workflow components with isolated service fixtures; no API or user profile.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/material-recovery-ui-smoke');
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
 activity:{completedCalls:59,model:{name:'测试分析模型',stage:'failed'}},
 stages:[{key:'intake',title:'读取本地资料',status:'blocked',next:'补读未完成资料后锁定产品与图需'}],
 evidencePackage:{version:1,contentHash:'synthetic',records:19,packets:6},
 coverage:[{file:'培训资料/产品培训.pptx',analyzed:41,total:42,readError:true,warnings:['产品培训 正文片段 1：HTTP 524 · 服务商网关响应超时']},
 {file:'需求文档/套图与 A+ 图需.xlsx',analyzed:79,total:80,readError:true,warnings:['套图需求 工作表正文片段 1：HTTP 524 · 服务商网关响应超时']},
 {file:'其他资料',analyzed:18,total:18,warnings:[]}]};
window.qaRun=run;let listener;window.qaUpdate=()=>listener?.({id:run.id});
window.studioDesktop={services:{onEvent:callback=>{listener=callback;return()=>{listener=undefined}},call:async(action)=>{window.qaCalls.push(action);if(action==='runs.resume'){await new Promise(resolve=>window.qaResume=resolve);run.status='running';run.workerActive=true;run.error='';run.label='补读产品培训 正文片段 1';run.activity.model={name:'测试分析模型',stage:'retrying',retry:1,maxRetries:2,startedAt:new Date().toISOString()};}if(action==='runs.pause'){run.status='paused';run.workerActive=true;run.label='暂停中，等待保存当前请求';}return {ok:true,data:{...run}};}}};
createRoot(document.getElementById('root')).render(<SkillRunPanel project={project} models={[]} onChange={()=>{}}/>);`;
const timer = setTimeout(() => { console.error('Recovery UI timed out'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'fixture.tsx'), fixture);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, cacheDir:path.join(output,'vite-cache'), plugins: [react(), { name: 'recovery-fixture', configureServer(vite) {
    vite.middlewares.use('/recovery-ui', async (_request, response) => {
      response.setHeader('Content-Type', 'text/html');
      response.end(await vite.transformIndexHtml('/recovery-ui', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><style>body{margin:0;padding:24px;background:#f5f7fb}#root{max-width:850px;margin:auto}.skill-run{padding:24px;background:white;border:1px solid #dce2ec;border-radius:16px}</style><script type="module" src="/build-cache/material-recovery-ui-smoke/fixture.tsx"></script></html>'));
    });
  }}], optimizeDeps: { entries: ['build-cache/material-recovery-ui-smoke/fixture.tsx'] }, server: { host: '127.0.0.1', port: 5237, strictPort: true, watch: null } });
  await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1000, height: 1000, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) }));
  win.webContents.on('console-message', event => { if (event.level === 'error' && !/WebSocket|vite.*connect|ERR_BLOCKED_BY_CLIENT/.test(event.message)) errors.push(event.message); });
  await win.loadURL(origin + '/recovery-ui');
  await wait(`document.body.innerText.includes('补读未完成资料') && !!document.querySelector('.skill-actions')`);
  const text = await evaluate('document.body.innerText');
  assert(text.includes('已读 41/42 个片段') && text.includes('已读 79/80 个片段') && text.includes('2 个文件未完成'));
  const diagnostic = await evaluate(`document.querySelector('[aria-label="资料补读诊断"]').innerText`);
  assert(diagnostic.includes('138/140') && diagnostic.includes('未读 2 个片段') && diagnostic.includes('正文片段 1') && diagnostic.includes('HTTP 524'));
  assert(diagnostic.includes('19 条来源 / 6 个证据包') && diagnostic.includes('无需重新读取全部资料'));
  assert.deepEqual(await evaluate('window.qaCalls.filter(a=>a!=="runs.get")'), []);
  assert(!text.includes('0/0'));
  assert(await evaluate(`[...document.querySelectorAll('details')].some(d=>d.open&&d.innerText.includes('资料读取覆盖记录'))`));
  await fs.writeFile(path.join(output, 'recovery.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='补读未完成资料').click()`);
  await wait(`!![...document.querySelectorAll('button')].find(b=>b.disabled&&b.textContent==='正在恢复已保存进度…')`);
  await evaluate('window.qaResume()');
  await wait(`document.body.innerText.includes('当前分析即将重试 1/2')`);
  assert.deepEqual(await evaluate('window.qaCalls.filter(a=>a!=="runs.get")'), ['runs.resume']);
  assert((await evaluate('document.body.innerText')).includes('已完成 59 次分析调用'));
  await fs.writeFile(path.join(output, 'retrying.png'), (await win.webContents.capturePage()).toPNG());
  assert((await evaluate(`document.querySelector('[aria-label="资料补读诊断"]').innerText`)).includes('HTTP 524'));
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='执行中 · 暂停新增调用').click()`);
  await wait(`!![...document.querySelectorAll('button')].find(b=>b.disabled&&b.textContent==='正在暂停，等待当前请求结束')`);
  assert.equal(await evaluate(`document.querySelector('.skill-heading .skill-badge').textContent`), '暂停中');
  assert(await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='重新读取更新资料与配置').disabled`));
  await fs.writeFile(path.join(output, 'pausing.png'), (await win.webContents.capturePage()).toPNG());
  await evaluate(`window.qaRun.workerActive=false;window.qaRun.label='已暂停，进度已保存';window.qaUpdate()`);
  await wait(`!![...document.querySelectorAll('button')].find(b=>!b.disabled&&b.textContent==='补读未完成资料')`);
  assert((await evaluate(`document.querySelector('[aria-label="资料补读诊断"]').innerText`)).includes('任务已暂停'));
  assert.deepEqual(await evaluate('window.qaCalls.filter(a=>a!=="runs.get")'), ['runs.resume','runs.pause']);
  await evaluate(`window.qaRun.coverage=[{file:'无法解析.xlsx',analyzed:0,total:0,readError:true,warnings:['文件无法解析，请检查原文件']}];window.qaUpdate()`);
  await wait(`document.querySelector('[aria-label="资料补读诊断"]').innerText.includes('尚未解析')`);
  assert(!(await evaluate('document.body.innerText')).includes('0/0'));
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, realApiCalls: 0, checks: ['visible per-file HTTP 524 and fragment locator', '138/140 completed and two unread fragments', 'saved 19 source records and 6 reusable packets', 'no automatic resume', 'zero fragments shown as unread', 'coverage expanded on failure', 'explicit resume then pause only', 'retry count and saved completion count retained', 'pausing disables resume and refresh until active request stops', 'paused progress can resume'], errors }, null, 2));
  await fs.rm(path.join(output, 'failure.txt'), { force: true });
  clearTimeout(timer); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); await fs.writeFile(path.join(output, 'failure.txt'), error.stack); clearTimeout(timer); await server?.close(); app.exit(1); });
