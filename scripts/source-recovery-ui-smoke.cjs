// Offline production-component interaction; separate profile, no HTTP/model calls.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'full-functional-audit-20261112', 'recovery-ui');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
app.disableHardwareAcceleration();
let win;
const timer = setTimeout(() => { console.error('Recovery UI timed out'); app.exit(1); }, 180000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const component = path.join(root, 'src/components/RunConversationContent.tsx').replaceAll('\\', '/');
  const css = path.join(root, 'src/styles.css').replaceAll('\\', '/');
  await fs.writeFile(path.join(output, 'index.html'), '<meta charset="utf-8"><div id="root"></div><script type="module" src="./entry.tsx"></script>');
  await fs.writeFile(path.join(output, 'entry.tsx'), `
import React from 'react'; import { createRoot } from 'react-dom/client';
import RunConversationContent from ${JSON.stringify(component)}; import ${JSON.stringify(css)};
const project={id:'offline-recovery',assets:[]};const models=[];
const run={id:'legacy-office',status:'blocked',failure:{kind:'validation',code:'SOURCE_PARSE_OUTDATED',recovery:'refresh-inputs',message:'旧版 Office 解析记录需要更新：图需文档.xlsx。'}};
window.auditCalls=[];createRoot(document.getElementById('root')).render(<RunConversationContent project={project} models={models} run={run} busy={false} error="" pendingAction="" onRun={()=>{}} perform={async(action,payload)=>{window.auditCalls.push({action,projectId:payload?.project?.id,modelCount:payload?.models?.length});return true;}}/>);
`);
  const { build } = await import('vite');
  const react = (await import('@vitejs/plugin-react')).default;
  await build({ configFile: false, root: output, base: './', plugins: [react()], build: { outDir: path.join(output, 'built'), emptyOutDir: false, minify: false } });
  win = new BrowserWindow({ show: false, width: 1100, height: 620, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true } });
  await win.loadFile(path.join(output, 'built/index.html'));
  const evaluate = code => win.webContents.executeJavaScript(code);
  for (let i = 0; i < 100 && !await evaluate('Boolean(document.querySelector("button"))'); i++) await new Promise(resolve => setTimeout(resolve, 50));
  const text = await evaluate('document.body.innerText');
  assert(text.includes('更新资料并恢复')); assert(!text.includes('继续执行'));
  assert(text.includes('包含源文件的新增或修改'));
  await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="更新资料并恢复").click()');
  assert.deepEqual(await evaluate('window.auditCalls'), [{ action: 'runs.refresh', projectId: 'offline-recovery', modelCount: 0 }]);
  await fs.writeFile(path.join(output, 'recovery.png'), (await win.webContents.capturePage()).toPNG());
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, component: 'RunConversationContent', action: 'runs.refresh', paidCalls: 0, productionProfileTouched: false }, null, 2));
  console.log('Recovery UI: current-source explanation and refresh action verified.');
  clearTimeout(timer); win.destroy(); app.exit(0);
}).catch(error => { console.error(error); clearTimeout(timer); win?.destroy(); app.exit(1); });
