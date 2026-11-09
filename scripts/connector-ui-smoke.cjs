// Hidden Chromium + real service bridge; only synthetic tasks and loopback traffic.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'build-cache/connector-ui-smoke');
app.setPath('userData', path.join(output, 'profile'));
let win, server, remote, connectors;
const timer = setTimeout(() => { console.error('UI smoke timed out'); app.exit(1); }, 60000);
async function evaluate(script) { return win.webContents.executeJavaScript(script); }
async function wait(script) { for (let n = 0; n < 200; n++) { if (await evaluate(script)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw Error('UI condition failed: ' + script); }
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const run = { id: 'sandbox-run', projectId: 'sandbox-project', status: 'running' }; let pauses = 0;
  remote = require('../desktop/remote-task-bridge.cjs').createRemoteTaskBridge({ get: async id => id === run.id ? run : null, pause: async () => { pauses++; run.status = 'paused'; }, resume: async () => { run.status = 'running'; } });
  connectors = require('../desktop/connector-service.cjs').createConnectorService();
  ipcMain.handle('sandbox-service', async (_event, { action, input }) => { try { const [service, method] = action.split('.'); const data = await ({ remote, connectors })[service][method](input); return { ok: true, data }; } catch (error) { return { ok: false, error: error.message }; } });
  await fs.writeFile(path.join(output, 'preload.cjs'), `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('studioDesktop',{services:{call:(action,input)=>ipcRenderer.invoke('sandbox-service',{action,input})}});`);
  await fs.writeFile(path.join(output, 'entry.tsx'), `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Remote from '/src/components/RemoteTaskSettings';import Connector from '/src/components/ConnectorSession';import Settings from '/src/components/Settings';import{initialState}from'/src/data';import '/src/styles.css';
function Fixture(){const[c,setC]=useState(null),[settings,showSettings]=useState(false),[state,setState]=useState(()=>({...initialState(),connectors:[{id:'sandbox-api',name:'沙盒 API',type:'API',endpoint:'http://127.0.0.1:12345/echo',enabled:false,status:'unverified'}]}));window.setConnector=setC;window.showSettings=()=>showSettings(true);if(settings)return <Settings state={state} onChange={p=>setState(s=>({...s,...p}))} onNotify={()=>{}}/>;return <><Remote projects={[{id:'sandbox-project',name:'沙盒项目',skillRunId:'sandbox-run'}]} config={{dmPolicy:'allowlist',allowedUsers:'sandbox-user'}}/>{c&&<Connector connector={c}/>}</>}createRoot(document.getElementById('root')).render(<Fixture/>);`);
  const { createServer } = await import('vite'), react = (await import('@vitejs/plugin-react')).default;
  server = await createServer({ root, configFile: false, cacheDir: path.join(output, 'vite-cache'), plugins: [react(), { name: 'connector-smoke', configureServer(vite) { vite.middlewares.use('/connector-smoke', async (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(await vite.transformIndexHtml('/connector-smoke', '<!doctype html><html><meta charset="utf-8"><div id="root"></div><script type="module" src="/build-cache/connector-ui-smoke/entry.tsx"></script></html>')); }); } }], optimizeDeps: { entries: ['build-cache/connector-ui-smoke/entry.tsx'] }, server: { host: '127.0.0.1', port: 0, watch: null } });
  await server.listen(); const origin = new URL(server.resolvedUrls.local[0]).origin;
  win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { preload: path.join(output, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(origin) && !/^(data|blob):/.test(details.url) }));
  await win.loadURL(origin + '/connector-smoke');
  await wait('!!document.querySelector("fieldset input")');
  const button = text => `[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)})`;
  assert(await evaluate(button('开启所选任务桥接') + '.disabled'));
  await evaluate('document.querySelector("fieldset input").click()');
  await evaluate(button('开启所选任务桥接') + '.click()'); await wait('document.body.textContent.includes("桥接已开启")');
  assert(remote.status().enabled); assert(!remote.status().allowResume);
  // Use UI-created endpoint, get secret only from the private test service return.
  const connection = await remote.start({ runIds: [run.id], dmPolicy: 'allowlist', allowedUsers: 'sandbox-user', allowResume: false });
  await evaluate(`window.setConnector(${JSON.stringify({ id: 'test', type: 'MCP', name: '沙盒 MCP', endpoint: connection.url })})`);
  await wait('!!document.querySelector("input[type=password]")');
  await evaluate(`{const e=document.querySelector('input[type=password]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(connection.token)});e.dispatchEvent(new Event('input',{bubbles:true}));}`);
  await evaluate(button('连接并发现工具') + '.click()'); await wait('document.body.textContent.includes("已连接，发现 2 个工具")');
  assert(await evaluate(button('执行工具') + '.disabled'));
  await evaluate(`{const e=document.querySelector('.tool-connection select');e.value='studio_task_pause';e.dispatchEvent(new Event('change',{bubbles:true}));const a=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(a,'{"runId":"sandbox-run","requestId":"ui-pause-once"}');a.dispatchEvent(new Event('input',{bubbles:true}));}`);
  await evaluate(`document.querySelector('[aria-label="沙盒 MCP 连接会话"] input[type=checkbox]').click()`);
  await evaluate(button('执行工具') + '.click()'); await wait('document.body.textContent.includes("paused")'); assert.equal(pauses, 1);
  assert(await evaluate(button('执行工具') + '.disabled'));
  await evaluate(button('关闭桥接并撤销授权') + '.click()'); await wait('document.body.textContent.includes("原令牌失效")'); assert(!remote.status().enabled);
  await evaluate('window.showSettings()'); await wait('!!document.querySelector(".settings-nav")');
  await evaluate(`[...document.querySelectorAll('.settings-nav button')].find(b=>b.textContent.includes('连接器')).click()`);
  await wait('!!document.querySelector("[aria-label=\\"沙盒 API 连接会话\\"]")');
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await fs.writeFile(path.join(output, 'ui.png'), await win.webContents.capturePage().then(image => image.toPNG()));
  const report = { ok: true, settingsNavigation: true, explicitProjectSelection: true, defaultResumeDisabled: true, realMcpDiscovery: true, confirmationRequired: true, pauseCalls: pauses, shutdownRevokes: true, paidCalls: 0, wechatMessages: 0 };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
  clearTimeout(timer); win.destroy(); await connectors.close(); await remote.close(); await server.close(); app.exit(0);
}).catch(async error => { console.error(error); await fs.mkdir(output, { recursive: true }); await fs.writeFile(path.join(output, 'failure.txt'), error.stack); clearTimeout(timer); win?.destroy(); await connectors?.close(); await remote?.close(); await server?.close(); app.exit(1); });
