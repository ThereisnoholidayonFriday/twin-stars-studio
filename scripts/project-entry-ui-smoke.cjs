// Exercise all three creation choices in the built application, offline.
const { app, BrowserWindow, protocol, net } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist');
const output = path.join(root, 'build-cache/full-functional-audit-20261112/project-entry');
app.setPath('userData', path.join(output, 'profile-' + Date.now()));
protocol.registerSchemesAsPrivileged([{ scheme: 'audit', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.disableHardwareAcceleration();
let win; const checks = [], errors = [];
const timer = setTimeout(() => { console.error('Project entry timeout'); app.exit(1); }, 60000);
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  protocol.handle('audit', request => {
    const file = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url).pathname));
    if (!file.startsWith(dist + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).href);
  });
  win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { contextIsolation: true, nodeIntegration: false, offscreen: true } });
  win.webContents.session.webRequest.onBeforeRequest((request, done) => done({ cancel: /^https?:/.test(request.url) }));
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  const run = code => win.webContents.executeJavaScript(code);
  async function wait(code) { for (let i = 0; i < 200; i++) { if (await run(`Boolean(${code})`)) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw Error('UI timeout: ' + code); }
  await win.loadURL('audit://app/index.html');
  await wait('document.querySelector(".new-project-button")');
  for (const [index, label] of [[0, '对话'], [1, '方案决策'], [2, '画布']]) {
    await run('document.querySelector(".new-project-button").click()');
    await wait('document.querySelector(".new-project-modal")');
    await run(`document.querySelectorAll('.new-task-options button')[${index}].click()`);
    await run('document.querySelector(".new-project-modal input").focus()');
    await win.webContents.insertText('验收' + label);
    await run('document.querySelector(".new-project-modal button[type=submit]").click()');
    await wait('!document.querySelector(".new-project-modal")');
    const selector = index === 2 ? '.canvas-workspace' : '.wb-composer';
    await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&e.getBoundingClientRect().width>0})()`);
    assert((await run('document.body.innerText')).includes('验收' + label));
    checks.push('Created ' + label + ' from the actual dialog and entered its usable workspace');
    win.webContents.invalidate();
    await new Promise(resolve => setTimeout(resolve, 350));
    await fs.writeFile(path.join(output, `entry-${index}.png`), (await win.webContents.capturePage()).toPNG());
  }
  await run(`new Promise((resolve,reject)=>window.dispatchEvent(new CustomEvent('studio:flush-workspace',{detail:{resolve,reject}})))`);
  await win.reload(); await wait('document.querySelector(".canvas-workspace")');
  for (const label of ['对话', '方案决策', '画布']) assert((await run('document.body.innerText')).includes('验收' + label));
  checks.push('All three projects survive reload');
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: true, checks, errors, providerCalls: 0, installedProfileTouched: false }, null, 2));
  console.log(JSON.stringify({ ok: true, checks }));
  clearTimeout(timer); win.destroy(); app.exit(0);
}).catch(error => { console.error(error); clearTimeout(timer); win?.destroy(); app.exit(1); });
