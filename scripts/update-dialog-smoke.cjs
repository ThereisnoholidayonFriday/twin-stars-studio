const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache/update-dialog-smoke');
app.setPath('userData', path.join(output, 'profile'));
app.disableHardwareAcceleration();
let server, win;
const checks = [];
const timeout = setTimeout(() => app.exit(1), 90000);
const evaluate = code => win.webContents.executeJavaScript(code);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(code) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(code)) return;
    await delay(50);
  }
  throw new Error(`Timed out: ${code}`);
}
const emit = patch => evaluate(`window.mock.emit(${JSON.stringify(patch)})`);
async function click(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(100);
}
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const { createServer } = await import('vite');
  const fixture = `<!doctype html><html lang="zh-CN"><body><div id="root"></div><script type="module">
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import UpdateNotice from '/src/components/UpdateNotice.tsx';
    import { saveWorkspace } from '/src/storage.ts';
    import '/src/styles.css'; import '/src/apple-ui.css';
    const mock = window.mock = { listeners: new Set(), calls: [], failBackup: false,
      state: { status:'available', version:'0.1.44', availableVersion:'0.1.45', autoCheck:true,
        progress:0, error:'', lastChecked:'', releaseNotes:'新增版本更新弹窗\\n- 支持暂不更新和立即更新。\\n- 安装前保存并备份项目。\\n- 修复更新说明显示。' },
      emit(patch) { Object.assign(this.state, patch); this.listeners.forEach(fn => fn({...this.state})); },
    };
    window.studioDesktop = { updates: {
      getState: async()=>({...mock.state}), onState: fn=>{ mock.listeners.add(fn); return ()=>mock.listeners.delete(fn); },
      download: async()=>{ mock.calls.push('download'); mock.emit({status:'downloading',progress:42});
        await new Promise(resolve=>mock.finish=resolve); return {...mock.state}; },
      install: async()=>{ mock.calls.push('install'); return true; },
    }};
    window.addEventListener('studio:flush-workspace', async event => {
      mock.calls.push('backup');
      if (mock.failBackup) event.detail.reject(new Error('backup failed'));
      else { await saveWorkspace({projects:[], marker:'saved-before-install'}); event.detail.resolve(); }
    });
    createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(UpdateNotice)));
  </script></body></html>`;
  server = await createServer({ root, server: { host: '127.0.0.1', port: 0 },
    plugins: [{ name: 'update-dialog-fixture', configureServer(s) {
      s.middlewares.use('/update-dialog-test', async (req, res, next) => {
        try { res.setHeader('Content-Type', 'text/html'); res.end(await s.transformIndexHtml('/update-dialog-test', fixture)); }
        catch (e) { next(e); }
      });
    } }],
  });
  await server.listen();
  win = new BrowserWindow({ show: false, width: 1000, height: 800,
    webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true } });
  win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); });
  await win.loadURL(server.resolvedUrls.local[0] + 'update-dialog-test?qa=update-dialog');
  await waitFor("!!document.querySelector('dialog[open]')");
  assert.match(await evaluate("document.querySelector('dialog').textContent"), /支持暂不更新和立即更新/);
  assert.deepEqual(await evaluate('mock.calls'), []);
  await fs.writeFile(path.join(output, 'update-dialog.png'), (await win.webContents.capturePage()).toPNG());
  checks.push('initial snapshot opens dialog with notes, no automatic download');
  await click('.desktop-update-actions .secondary');
  await waitFor("!document.querySelector('dialog[open]')");
  await emit({ status: 'available' });
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"), false);
  checks.push('postpone suppresses repeat prompt for the same version');
  await emit({ availableVersion: '0.1.46' });
  await waitFor("!!document.querySelector('dialog[open]')");
  await click('.desktop-update-actions .primary');
  await waitFor("document.querySelector('progress')?.value === 42");
  await click('.desktop-update-actions .secondary');
  await emit({ status: 'downloaded', progress: 100 });
  await evaluate('mock.finish()');
  await delay(100);
  assert.deepEqual(await evaluate('mock.calls'), ['download']);
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"), false);
  checks.push('postpone during download prevents automatic installation');
  await emit({ status: 'available', availableVersion: '0.1.47' });
  await waitFor("!!document.querySelector('dialog[open]')");
  await click('.desktop-update-actions .primary');
  await emit({ status: 'error', error: '网络中断，请重试' });
  await evaluate('mock.finish()');
  await waitFor("document.querySelector('[role=alert]')?.textContent.includes('网络中断')");
  await click('.desktop-update-actions .primary');
  await evaluate('mock.failBackup = true');
  await emit({ status: 'downloaded', progress: 100, error: '' });
  await evaluate('mock.finish()');
  await waitFor("document.querySelector('[role=alert]')?.textContent.includes('应用尚未重启')");
  assert.equal(await evaluate("mock.calls.includes('install')"), false);
  checks.push('download retry works and failed backup blocks installation');
  await evaluate('mock.failBackup = false');
  await click('.desktop-update-actions .primary');
  await waitFor("mock.calls.includes('install')");
  assert.deepEqual((await evaluate('mock.calls')).slice(-2), ['backup', 'install']);
  const backup = await evaluate(`new Promise((resolve,reject)=>{
    const request=indexedDB.open('twin-stars-studio-qa-update-dialog',1);
    request.onsuccess=()=>{const db=request.result;const tx=db.transaction('workspace','readonly');
      const get=tx.objectStore('workspace').get('update-backup');get.onsuccess=()=>resolve(get.result);tx.oncomplete=()=>db.close();};
    request.onerror=()=>reject(request.error);
  })`);
  assert.equal(backup.state.marker, 'saved-before-install');
  checks.push('immediate update installs only after persisted project backup');
  await win.setSize(420, 700);
  await delay(100);
  assert(await evaluate("document.querySelector('dialog').getBoundingClientRect().width <= innerWidth"));
  checks.push('dialog fits narrow window');
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks }, null, 2));
  console.log(JSON.stringify({ ok: true, checks }));
  await server.close(); clearTimeout(timeout); app.exit(0);
}).catch(async error => { console.error(error); await server?.close(); clearTimeout(timeout); app.exit(1); });
