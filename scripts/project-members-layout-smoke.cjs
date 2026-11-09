// Isolated real-component layout test. No user data or model calls.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache', 'project-members-layout-smoke');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let win, server;
const errors = [], checks = [];
const run = source => win.webContents.executeJavaScript(source);
async function wait(source) {
  for (let index = 0; index < 200; index++) { if (await run(source)) return; await delay(50); }
  throw new Error('UI wait timed out: ' + source);
}
async function click(selector) {
  const point = await run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)} })()`);
  win.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 });
  await delay(100);
}
async function bounds(name) {
  const result = await run(`(() => { const p = document.querySelector('.project-members-menu'), r = p.getBoundingClientRect(), hit = document.elementFromPoint(r.left+30,Math.min(r.bottom-10,r.top+65)); return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,viewportWidth:innerWidth,viewportHeight:innerHeight,scroll:p.scrollHeight>p.clientHeight,overflow:p.scrollWidth>p.clientWidth,visible:p.contains(hit),topLayer:p.matches(':popover-open'),background:getComputedStyle(p).backgroundColor}; })()`);
  assert(result.left >= 7 && result.top >= 7 && result.right <= result.viewportWidth - 7 && result.bottom <= result.viewportHeight - 7, name + ': out of viewport ' + JSON.stringify(result));
  assert(result.scroll && !result.overflow && result.visible && result.topLayer, name + ': clipping/scroll failure ' + JSON.stringify(result));
  checks.push({ name, ...result });
  return result;
}
const fixture = `import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ProjectMembers from '/src/components/ProjectMembers.tsx';
import {useDismissibleMenus} from '/src/components/DismissibleMenus.tsx';
import {makeProject} from '/src/data.ts';
import '/src/styles.css';import '/src/apple-ui.css';import '/src/chatstars.css';
const models=Array.from({length:40},(_,i)=>({id:'qa-'+i,name:i===1?'VeryLongModelName'.repeat(12):'测试成员 '+(i+1),provider:'QA',baseUrl:'',modelId:'',status:'demo',capabilities:['text','vision'],concurrency:1}));
function Fixture(){useDismissibleMenus();const [project,setProject]=useState({...makeProject('布局验收','fine',false),kind:'chat',participantModelIds:['qa-0','qa-2']});const [canvas,setCanvas]=useState(false);const [settings,setSettings]=useState(0);return <main className={canvas?'canvas-mode':''}>
<button id='outside' onClick={()=>setCanvas(!canvas)}>切换主题</button><output id='settings'>{settings}</output><output id='count'>{project.participantModelIds.length}</output>
<div className='fixture-clip'><ProjectMembers project={project} models={models} onChange={patch=>setProject(p=>({...p,...patch}))} onSettings={()=>setSettings(n=>n+1)}/></div></main>}
createRoot(document.getElementById('root')).render(<Fixture/>);`;
const timer = setTimeout(() => { console.error('Project members layout smoke timed out'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'fixture.tsx'), fixture);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, plugins: [react(), { name: 'member-layout-fixture', configureServer(vite) {
    vite.middlewares.use('/members-layout', async (_request, response) => {
      response.setHeader('Content-Type', 'text/html');
      response.end(await vite.transformIndexHtml('/members-layout', '<!doctype html><html><meta charset="utf-8"><body><div id="root"></div><style>body{margin:0}#outside{margin:12px}.fixture-clip{position:absolute;left:8px;right:8px;top:70px;height:110px;overflow:hidden;transform:translateZ(0)}.project-members{justify-content:flex-end;padding:8px}.project-members>span:first-child{margin-right:auto}.project-member{max-width:140px}</style><script type="module" src="/build-cache/project-members-layout-smoke/fixture.tsx"></script></body></html>'));
    });
  } }], optimizeDeps: { entries: ['build-cache/project-members-layout-smoke/fixture.tsx'] }, server: { host: '127.0.0.1', port: 0, watch: { ignored: ['**/build-cache/**','**/release/**','**/.pnpm-store/**','**/resources/**'] } } });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', event => { if (event.level === 'error' && !/WebSocket|vite.*connect|ERR_BLOCKED_BY_CLIENT/.test(event.message)) errors.push(event.message); });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) }));
  await win.loadURL(origin + '/members-layout');
  await wait(`!!document.querySelector('[aria-label="选择项目成员"]')`);
  const trigger = '[aria-label="选择项目成员"]';
  await click(trigger); await wait(`!!document.querySelector('.project-members-menu:popover-open')`);
  await bounds('chat-right-edge');
  await fs.writeFile(path.join(output, 'chat.png'), (await win.webContents.capturePage()).toPNG());
  await click('.project-members-menu label:nth-of-type(2) input');
  assert.equal(await run(`document.querySelector('#count').textContent`), '3');
  assert(await run(`!!document.querySelector('.project-members-menu:popover-open')`), 'selection dismissed menu');
  await run(`document.querySelector('.project-members-menu').scrollTop=99999`);
  await delay(100);
  await click('.project-members-menu > button');
  assert.equal(await run(`document.querySelector('#settings').textContent`), '1');
  assert.equal(await run(`!!document.querySelector('.project-members-menu')`), false);
  checks.push({ name: 'member-selection-retains-menu-and-scroll-reaches-settings', pass: true });
  await click('#outside');
  await click(trigger);
  const canvas = await bounds('canvas-right-edge');
  assert.equal(canvas.background, 'rgb(35, 39, 48)');
  win.setContentSize(320, 500); await delay(250);
  await bounds('canvas-narrow-resize-while-open');
  await fs.writeFile(path.join(output, 'canvas-narrow.png'), (await win.webContents.capturePage()).toPNG());
  win.setContentSize(520, 240); await delay(250);
  await bounds('short-window-upward-menu');
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await wait(`!document.querySelector('.project-members-menu')`);
  await click(trigger); await click('#outside');
  await wait(`!document.querySelector('.project-members-menu')`);
  await click(trigger);
  await run(`document.querySelector('.project-members-picker').dispatchEvent(new CustomEvent('dismiss-menu'))`);
  await wait(`!document.querySelector('.project-members-menu')`);
  checks.push({ name: 'escape-outside-click-and-existing-dismiss-event', pass: true });
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, errors }, null, 2));
  console.log(JSON.stringify({ ok: true, checks, errors }));
}).catch(async error => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: String(error.stack || error), checks, errors }, null, 2));
  console.error(error);
}).finally(async () => { clearTimeout(timer); win?.destroy(); await server?.close(); app.exit(checks.some(check=>check.name==='escape-outside-click-and-existing-dismiss-event') && !errors.length ? 0 : 1); });
