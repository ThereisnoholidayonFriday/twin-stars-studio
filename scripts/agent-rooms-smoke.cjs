// Real Electron + React + Studio services + two HTTP Agent identities; isolated synthetic profile.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
if (!process.env.TWIN_SMOKE_RUN_ID || !process.env.TWIN_SMOKE_OUTPUT) {
  const error = '请使用 node scripts/run-agent-rooms-smoke.cjs，启动前需要检查 Windows 进程权限并建立本次测试报告。';
  const reportDirectory = path.resolve(__dirname, '../build-cache/agent-rooms-smoke');
  require('node:fs').mkdirSync(reportDirectory, { recursive: true });
  require('node:fs').writeFileSync(path.join(reportDirectory, 'report.json'), JSON.stringify({
    passed: false, status: 'failed', reason: 'unsupported-direct-launch', error, finishedAt: new Date().toISOString(),
  }, null, 2));
  console.error(error);
  app.exit(1);
  return;
}
const runId = process.env.TWIN_SMOKE_RUN_ID;
const output = path.resolve(process.env.TWIN_SMOKE_OUTPUT);
const outputUrl = path.relative(process.cwd(), output).split(path.sep).join('/');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win, server, services;
let completedCases;
app.on('window-all-closed', () => {}); // Finish async service cleanup before the explicit exit.
const timer = setTimeout(() => { console.error('Agent room UI timeout'); app.exit(1); }, 90000);
const evaluate = code => win.webContents.executeJavaScript(code);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(code) { for (let i = 0; i < 180; i++) { if (await evaluate(code)) return; await delay(100); } throw Error('UI timeout: ' + code); }
const click = text => evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`);
const type = (selector, value) => evaluate(`{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));}`);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile: app.getPath('userData'), folders: {}, web: {}, credentials: { list: async () => [] }, notify: () => {}, runnerFactory: () => ({ taskSubmit() {}, recover: async () => {}, close: async () => {} }) });
  await services.recover();
  ipcMain.handle('qa:rooms', async (_event, action, input) => { try { return { ok: true, data: await services.call(action, input) }; } catch (error) { return { ok: false, error: error.message }; } });
  await fs.writeFile(path.join(output, 'preload.cjs'), `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('qa:rooms',action,input)}});`);
  await fs.writeFile(path.join(output, 'index.html'), '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script></html>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `import React from 'react';import{createRoot}from'react-dom/client';import AgentRoom from'/src/components/AgentRoom.tsx';import'/src/styles.css';createRoot(document.getElementById('root')).render(<div style={{height:'100vh'}}><AgentRoom project={{id:'room-ui',name:'新品视觉方案',activeConversationId:'room-chat'}} onBack={()=>{window.backWorked=true}}/></div>);`);
  const { createServer } = await import('vite');
  server = await createServer({ root: path.resolve('.'), server: { host: '127.0.0.1', port: 0 } }); await server.listen();
  win = new BrowserWindow({ width: 1280, height: 850, show: false, webPreferences: { preload: path.join(output, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  const errors = [];
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  await win.loadURL(`http://127.0.0.1:${server.httpServer.address().port}/${outputUrl}/index.html`);
  await waitFor('document.body.innerText.includes("把任务交给你的 Agent 团队")');
  await click('添加第一个 Agent');
  await type('input[placeholder="例如：研究员 Codex"]', '研究员');
  await type('input[placeholder="例如：核对资料与来源"]', '整理产品事实和来源');
  await click('生成接入说明');
  await waitFor('document.body.innerText.includes("研究员 的连接已准备好")');
  await click('关闭接入说明');
  const initial = await services.call('rooms.open', { projectId: 'room-ui', conversationId: 'room-chat', name: '新品视觉方案' });
  const roomId = initial.group.id;
  const checker = await services.call('rooms.invite', { roomId, name: '审核员', role: '检查依据与缺口' });
  const ask = async (route, data) => { const response = await fetch(checker.url + route, { method: data ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + checker.token }, body: data ? JSON.stringify(data) : undefined }); assert.equal(response.status, 200); return response.json(); };
  await type('textarea[aria-label="协作消息内容"]', '@审核员 请核对新品方案中的材料描述，列出需要我确认的部分。');
  await click('发送');
  await waitFor('document.body.innerText.includes("等待 Agent 读取")');
  const ownerMessage = (await ask('/messages')).messages.at(-1);
  await ask('/messages', { text: '已核对。**材质描述有来源**，但目前没有检测报告支持耐候年限。\n\n建议保留已证实的材质信息，耐候年限等待你补充依据。', replyTo: ownerMessage.seq, requestId: 'ui-agent-answer' });
  await waitFor('document.body.innerText.includes("耐候年限等待你补充依据")');
  await evaluate(`document.querySelector('button[aria-label="回复消息 2"]').click()`);
  assert(await evaluate('document.activeElement?.getAttribute("aria-label") === "协作消息内容"'), 'reply must focus the composer');
  await type('textarea[aria-label="协作消息内容"]', '同意，先保留有依据的内容。');
  await evaluate(`document.querySelector('textarea[aria-label="协作消息内容"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}))`);
  await waitFor('document.querySelector("textarea[aria-label=协作消息内容]").value === ""');
  const final = await services.call('rooms.snapshot', { roomId });
  assert.equal(final.messages.at(-1).replyTo, 2);
  assert.equal(final.messages.at(-1).author.human, true);
  await click('暂停协作'); await waitFor('document.body.innerText.includes("恢复协作")');
  assert.equal((await ask('/inbox')).needsAttention, false);
  await click('恢复协作'); await waitFor('document.body.innerText.includes("暂停协作")');
  await fs.writeFile(path.join(output, 'desktop.png'), (await win.webContents.capturePage()).toPNG());
  win.setSize(650, 780); await delay(500);
  assert(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'narrow layout must not overflow horizontally');
  await fs.writeFile(path.join(output, 'narrow.png'), (await win.webContents.capturePage()).toPNG());
  await click('返回 ChatStars'); assert(await evaluate('window.backWorked === true'));
  assert.deepEqual(errors, []);
  completedCases = ['real Studio IPC', 'member creation', 'owner send', 'HTTP Agent reply', 'reply threading and keyboard focus', 'Ctrl+Enter send', 'pause/resume', 'desktop/narrow layout', 'back navigation'];
}).catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(async () => {
  try {
    win?.destroy();
    const cleanup = await Promise.allSettled([services?.close(), server?.close()]);
    for (const result of cleanup) if (result.status === 'rejected') throw result.reason;
    if (completedCases && !process.exitCode) {
      await fs.writeFile(path.join(output, 'result.json'), JSON.stringify({ runId, passed: true, cases: completedCases, modelCalls: 0 }, null, 2));
      console.log('Agent room desktop smoke completed: ' + runId);
    }
  } catch (error) { console.error(error.stack); process.exitCode = 1; }
  finally { clearTimeout(timer); app.exit(process.exitCode || 0); }
});
