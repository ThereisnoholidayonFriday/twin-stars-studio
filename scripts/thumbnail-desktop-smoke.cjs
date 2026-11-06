// pnpm exec electron scripts/thumbnail-desktop-smoke.cjs
// Real packaged protocol/CSP, generated fixtures, isolated profile, no model calls.
// Hardware acceleration is intentionally left at Electron's normal setting.
const { app, BrowserWindow, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'thumbnail-desktop-smoke');
const fixtureRoot = path.join(output, 'fixture');
app.setPath('userData', path.join(output, `profile-${Date.now()}`));
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: {
  standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true,
} }]);
let win;
const errors = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { ok: false, generatedFixturesOnly: true, hiddenWindow: true, errors };
const fixture = String.raw`
import { createImageThumbnail } from './imageThumbnail.js';
const violations = [];
const localFetchCalls = [];
window.addEventListener('securitypolicyviolation', event => violations.push({ directive: event.violatedDirective, blockedURI: event.blockedURI }));
const originalFetch = window.fetch.bind(window);
window.fetch = (input, options) => {
  const url = typeof input === 'string' ? input : input.url || String(input);
  if (/^(data:|blob:)/.test(url)) localFetchCalls.push(url.slice(0, 32));
  return originalFetch(input, options);
};
const assert = (value, reason) => { if (!value) throw new Error(reason); };
const dataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
});
const digest = async blob => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), value => value.toString(16).padStart(2, '0')).join('');
async function dimensions(url) {
  const image = new Image();
  try { image.src = url; await image.decode(); return { width: image.naturalWidth, height: image.naturalHeight }; }
  finally { image.removeAttribute('src'); }
}
async function fixtureBlob(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#d9e6ef'; context.fillRect(0, 0, width, height);
  context.fillStyle = '#0066d6'; context.fillRect(0, 0, width / 2, height / 2);
  context.fillStyle = '#ffd37a'; context.fillRect(width / 2, height / 2, width / 2, height / 2);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  canvas.width = 1; canvas.height = 1;
  return blob;
}
window.thumbnailReport = { state: 'running' };
(async () => {
  const cases = [];
  for (const test of [
    { name: 'data-wide', kind: 'data', width: 4096, height: 2048 },
    { name: 'data-long', kind: 'data', width: 1200, height: 24000 },
    { name: 'blob-wide', kind: 'blob', width: 4096, height: 2048 },
    { name: 'blob-long', kind: 'blob', width: 1200, height: 24000 },
    { name: 'data-small', kind: 'data', width: 80, height: 120 },
  ]) {
    const blob = await fixtureBlob(test.width, test.height);
    const before = await digest(blob);
    const source = test.kind === 'data' ? await dataUrl(blob) : URL.createObjectURL(blob);
    let preview;
    try {
      const started = performance.now();
      preview = await createImageThumbnail(source);
      const displayed = await dimensions(preview);
      const original = await dimensions(source);
      const isLarge = Math.max(test.width, test.height) > 1280;
      assert(Math.max(displayed.width, displayed.height) <= 1280, test.name + ': preview is too large');
      assert(displayed.width <= test.width && displayed.height <= test.height, test.name + ': preview enlarged');
      assert(original.width === test.width && original.height === test.height, test.name + ': original changed');
      assert(await digest(blob) === before, test.name + ': original bytes changed');
      assert(isLarge ? preview !== source && preview.startsWith('blob:') : preview === source, test.name + ': unexpected preview source');
      cases.push({ ...test, displayed, original, originalBytesUnchanged: true, previewKind: preview.startsWith('blob:') ? 'blob' : 'data', elapsedMs: Math.round(performance.now() - started) });
      document.querySelector('pre').textContent = JSON.stringify(cases, null, 2);
    } finally {
      if (preview && preview !== source) URL.revokeObjectURL(preview);
      if (test.kind === 'blob') URL.revokeObjectURL(source);
    }
  }
  await new Promise(resolve => setTimeout(resolve, 100));
  assert(localFetchCalls.length === 0, 'data/blob image decoding attempted fetch');
  assert(violations.length === 0, 'desktop CSP violation');
  window.thumbnailReport = { state: 'complete', cases, localFetchCalls, violations };
})().catch(error => { window.thumbnailReport = { state: 'failed', error: String(error.stack || error), violations, localFetchCalls }; });
`;
const timeout = setTimeout(() => { console.error('Thumbnail desktop verification timed out'); app.exit(1); }, 120000);
app.whenReady().then(async () => {
  await fs.mkdir(fixtureRoot, { recursive: true });
  const { transformWithEsbuild } = await import('vite');
  const helper = await fs.readFile(path.join(root, 'src', 'imageThumbnail.ts'), 'utf8');
  const compiled = await transformWithEsbuild(helper, 'imageThumbnail.ts', { format: 'esm', target: 'es2022' });
  await fs.writeFile(path.join(fixtureRoot, 'imageThumbnail.js'), compiled.code);
  await fs.writeFile(path.join(fixtureRoot, 'thumbnail-qa.js'), fixture);
  await fs.writeFile(path.join(fixtureRoot, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Desktop thumbnail verification</title></head><body><h1>Desktop thumbnail verification</h1><pre>Running generated fixtures…</pre><script type="module" src="/thumbnail-qa.js"></script></body></html>');
  const { desktopHandler, APP_URL, CSP } = await import('../desktop/protocol.mjs');
  report.csp = CSP;
  protocol.handle('twin-stars', desktopHandler(fixtureRoot));
  win = new BrowserWindow({ width: 1000, height: 900, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  win.webContents.on('render-process-gone', (_event, details) => errors.push(JSON.stringify(details)));
  win.webContents.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(twin-stars:|data:|blob:|devtools:)/.test(details.url) }));
  await win.loadURL(APP_URL);
  for (let count = 0; count < 600; count++) {
    const result = await win.webContents.executeJavaScript('window.thumbnailReport || null');
    if (result && result.state !== 'running') { report.result = result; break; }
    await delay(100);
  }
  report.gpu = {
    hardwareAccelerationEnabled: app.isHardwareAccelerationEnabled(),
    featureStatus: app.getGPUFeatureStatus(),
    basic: await app.getGPUInfo('basic'),
  };
  assert.equal(report.result?.state, 'complete', JSON.stringify(report.result));
  assert.equal(report.result.cases.length, 5);
  assert.deepEqual(errors, []);
  assert.deepEqual(report.result.localFetchCalls, []);
  assert.deepEqual(report.result.violations, []);
  report.ok = true;
}).catch(error => { report.error = String(error.stack || error); }).finally(async () => {
  clearTimeout(timeout);
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  win?.destroy();
  app.exit(report.ok ? 0 : 1);
});
