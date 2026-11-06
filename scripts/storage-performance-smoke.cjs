// pnpm exec electron scripts/storage-performance-smoke.cjs
// Isolated profile + QA database. Synthetic strings only; no credentials, user projects or model calls.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path'), fs = require('node:fs/promises'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'build-cache', 'storage-performance-smoke');
app.setPath('userData', path.join(output, 'profile-' + randomUUID()));
app.disableHardwareAcceleration();
let server, win;
const errors = [], progress = [];
const evaluate = source => win.webContents.executeJavaScript(source);
async function ready() {
  for (let i = 0; i < 150; i++) {
    if (await evaluate('!!window.storagePerformance')) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Storage acceptance fixture did not load');
}
const timeout = setTimeout(async () => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: 'Storage smoke timed out', progress, errors }, null, 2));
  app.exit(1);
}, 180000);
function step(name) { progress.push(name); console.log('[storage-performance] ' + name); }
app.whenReady().then(async () => {
  await fs.mkdir(output, { recursive: true });
  const { createServer } = await import('vite');
  const fixture = '<!doctype html><html lang="zh"><meta charset="utf-8"><title>Storage performance acceptance</title><body><p>合成大图片存储验收</p><script type="module" src="/scripts/storage-performance-fixture.mjs"></script></body></html>';
  server = await createServer({ root, server: { host: '127.0.0.1', port: 0, strictPort: false },
    plugins: [{ name: 'storage-performance-fixture', configureServer(vite) {
      vite.middlewares.use('/storage-performance-test', async (_request, response, next) => {
        try { response.setHeader('Content-Type', 'text/html'); response.end(await vite.transformIndexHtml('/storage-performance-test', fixture)); }
        catch (error) { next(error); }
      });
    } }],
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    callback({ cancel: !['data:', 'blob:', 'devtools:'].includes(url.protocol) && url.origin !== origin });
  });
  win = new BrowserWindow({ show: false, width: 1100, height: 800,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  win.webContents.on('render-process-gone', (_event, details) => errors.push(JSON.stringify(details)));
  await win.loadURL(origin + '/storage-performance-test?qa=storage-performance');
  await ready();
  step('Seed synthetic >= 200 MiB legacy v1 state');
  const fixtureInfo = await evaluate('storagePerformance.seedLegacy()');
  step('Migrate and verify full content, deduplication and metadata size');
  const migrated = await evaluate('storagePerformance.migrate()');
  step('Verify 20 consecutive viewport-only saves');
  const viewport = await evaluate('storagePerformance.viewportSaves()');
  step('Load state, edit a nested field in place, save and verify');
  await evaluate('storagePerformance.mutableRoundTrip()');
  step('Abort a real write transaction, verify prior state, then retry the identical object');
  await evaluate('storagePerformance.transactionAbort()');
  step('Verify both backup paths and detached value retention');
  const backups = await evaluate('storagePerformance.backups()');
  const warm = await evaluate('storagePerformance.snapshot()');
  step('Reload renderer and verify cold hydration / reference reuse');
  await win.reload(); await ready();
  const cold = await evaluate('storagePerformance.afterReload(' + JSON.stringify(backups) + ')');
  // Vite HMR socket is not needed for this isolated test; suppress its expected blocked warning.
  const unexpectedErrors = errors.filter(message => !/WebSocket|vite.*connect|ERR_BLOCKED_BY_CLIENT/.test(message));
  assert.deepEqual(unexpectedErrors, []);
  const measurements = [...warm.measurements, ...cold.measurements];
  const viewportMeasurements = measurements.filter(row => /^viewport-save-/.test(row.name));
  const legacyPut = measurements.find(row => row.name === 'legacy-v1-write').writes.reduce((sum, row) => sum + row.durationMs, 0);
  const viewportPuts = viewportMeasurements.flatMap(row => row.writes).map(row => row.durationMs);
  const report = { ok: true, electron: process.versions.electron, chromium: process.versions.chrome,
    fixture: fixtureInfo, checks: [...warm.checks, ...cold.checks], migrated, viewport, reloaded: cold.stats,
    summary: { legacySynchronousPutMs: legacyPut, viewportSynchronousPutMedianMs: [...viewportPuts].sort((a, b) => a - b)[Math.floor(viewportPuts.length / 2)],
      viewportSynchronousPutMaxMs: Math.max(...viewportPuts), viewportLargeValueWrites: 0,
      viewportLongTasks: viewportMeasurements.flatMap(row => row.longTasks) }, measurements, errors: unexpectedErrors,
    note: 'Hidden isolated Electron storage test with synthetic repeated inline payloads. Timing is measured on this machine; this is not a production canvas FPS benchmark.' };
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: report.ok, fixture: report.fixture, checks: report.checks, summary: report.summary, report: path.join(output, 'report.json') }));
  clearTimeout(timeout); win.destroy(); await server.close(); app.exit(0);
}).catch(async error => {
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ok: false, error: error.stack || String(error), progress, errors }, null, 2));
  console.error(error); clearTimeout(timeout); await server?.close(); app.exit(1);
});
