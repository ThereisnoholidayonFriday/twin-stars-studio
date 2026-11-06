// Real historical IndexedDB migration, in a fresh isolated copy only.
// No App, background services, credential files, user content logging or network.
const { app, BrowserWindow, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const backup = path.join(root, 'build-cache', 'skills-settings-backup-20261106-151359', 'profile', 'IndexedDB');
const output = path.join(root, 'build-cache', 'workspace-migration-smoke');
const profile = path.join(output, 'profile-' + randomUUID());
const fixtureRoot = path.join(output, 'fixture');
// Set this before ready: Electron never opens the installed client's profile.
app.setPath('userData', profile);
protocol.registerSchemesAsPrivileged([{ scheme: 'twin-stars', privileges: {
  standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true,
} }]);
let win;
const report = { ok: false, copiedOnlyIndexedDB: true, installedProfileUsed: false, modelCalls: 0, blockedExternalRequests: 0, consoleErrorCount: 0 };
let stage = 'prepare';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function checkpoint(value) {
  stage = value;
  await fs.writeFile(path.join(output, 'progress.json'), JSON.stringify({ stage }));
}
async function byteCount(directory) {
  let bytes = 0, files = 0;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const item = path.join(directory, entry.name);
    if (entry.isDirectory()) { const count = await byteCount(item); bytes += count.bytes; files += count.files; }
    else if (entry.isFile()) { bytes += (await fs.stat(item)).size; files++; }
    else throw new Error('UNEXPECTED_BACKUP_ENTRY');
  }
  return { bytes, files };
}
const fixture = String.raw`
const DB = 'twin-stars-studio';
const report = window.migrationReport = { state: 'running', stage: 'read-legacy', timings: [], checks: [] };
const ensure = (value, code) => { if (!value) throw new Error(code); };
let stage = 'read-legacy';
const measured = async (name, work) => {
  stage = name; report.stage = name;
  const started = performance.now(); const value = await work();
  report.timings.push({ name, durationMs: Math.round((performance.now() - started) * 100) / 100 });
  return value;
};
const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open(DB);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(new Error('DATABASE_OPEN_FAILED'));
});
async function storedState() {
  const db = await open();
  return new Promise((resolve, reject) => {
    let record;
    const transaction = db.transaction('workspace', 'readonly');
    const request = transaction.objectStore('workspace').get('state');
    request.onsuccess = () => { record = request.result; };
    transaction.oncomplete = () => { db.close(); resolve(record); };
    transaction.onabort = transaction.onerror = () => { db.close(); reject(new Error('DATABASE_READ_FAILED')); };
  });
}
function statistics(state) {
  const seen = new WeakSet(), unique = new Set(), queue = [state];
  let objects = 0, totalStringCharacters = 0, largeStringOccurrences = 0, uniqueLargeStringCharacters = 0;
  while (queue.length) {
    const value = queue.pop();
    if (typeof value === 'string') {
      totalStringCharacters += value.length;
      if (value.length >= 32768) {
        largeStringOccurrences++;
        if (!unique.has(value)) { unique.add(value); uniqueLargeStringCharacters += value.length; }
      }
    } else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value); objects++;
      for (const child of Object.values(value)) queue.push(child);
    }
  }
  return { objects, totalStringCharacters, largeStringOccurrences, uniqueLargeValues: unique.size, uniqueLargeStringCharacters };
}
async function sameFields(left, right) {
  const pairs = [[left, right]], seen = new WeakMap();
  let fields = 0;
  while (pairs.length) {
    const [a, b] = pairs.pop(); fields++;
    if (Object.is(a, b)) continue;
    ensure(typeof a === typeof b && a !== null && b !== null, 'FIELD_TYPE_MISMATCH');
    ensure(typeof a === 'object', 'FIELD_VALUE_MISMATCH');
    if (seen.has(a)) { ensure(seen.get(a) === b, 'SHARED_REFERENCE_MISMATCH'); continue; }
    seen.set(a, b);
    ensure(Object.prototype.toString.call(a) === Object.prototype.toString.call(b), 'OBJECT_TYPE_MISMATCH');
    if (a instanceof Date) { ensure(a.getTime() === b.getTime(), 'DATE_MISMATCH'); continue; }
    if (a instanceof Blob) {
      ensure(a.size === b.size && a.type === b.type, 'BLOB_METADATA_MISMATCH');
      if (a instanceof File) ensure(a.name === b.name && a.lastModified === b.lastModified, 'FILE_METADATA_MISMATCH');
      pairs.push([await a.arrayBuffer(), await b.arrayBuffer()]); continue;
    }
    if (a instanceof ArrayBuffer || ArrayBuffer.isView(a)) {
      const x = a instanceof ArrayBuffer ? new Uint8Array(a) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      const y = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      ensure(x.length === y.length && x.every((value, index) => value === y[index]), 'BINARY_MISMATCH'); continue;
    }
    if (a instanceof Map || a instanceof Set) { ensure(a.size === b.size, 'COLLECTION_SIZE_MISMATCH'); pairs.push([[...a], [...b]]); continue; }
    if (Array.isArray(a)) ensure(a.length === b.length, 'ARRAY_LENGTH_MISMATCH');
    const keys = Object.keys(a), other = Object.keys(b);
    ensure(keys.length === other.length, 'FIELD_COUNT_MISMATCH');
    for (const key of keys) { ensure(Object.hasOwn(b, key), 'FIELD_MISSING'); pairs.push([a[key], b[key]]); }
    if (fields % 256 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return fields;
}
const writes = [];
const originalPut = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (value, key) {
  const started = performance.now();
  const request = originalPut.apply(this, arguments);
  writes.push({ store: this.name, durationMs: performance.now() - started });
  return request;
};
(async () => {
  const initialDb = await open();
  report.initialDatabaseVersion = initialDb.version; initialDb.close();
  const original = await measured('legacy-read', storedState);
  ensure(original && original.version === 1 && !original.storageFormat, 'EXPECTED_LEGACY_WORKSPACE');
  report.original = await measured('count-original', () => statistics(original));
  report.counts = {
    projects: original.projects?.length || 0,
    assets: (original.projects || []).reduce((total, project) => total + (project.assets?.length || 0), 0),
    canvases: (original.projects || []).reduce((total, project) => total + (project.canvases?.length || 0), 0),
    models: original.models?.length || 0,
  };
  const storage = await import('./storage.js');
  await measured('migration-save', () => storage.saveWorkspace(original));
  let loaded = await measured('migration-reload', () => storage.loadWorkspace());
  report.comparedFields = await measured('compare-all-fields', () => sameFields(original, loaded));
  report.checks.push('Every original field and shared reference preserved after migration');
  const disk = await storedState();
  ensure(disk.storageFormat === 2, 'STORAGE_FORMAT_NOT_UPGRADED');
  report.metadata = statistics(disk);
  ensure(report.metadata.largeStringOccurrences === 0, 'LARGE_STRINGS_REMAIN_IN_METADATA');
  const start = writes.length;
  const sentinel = '__isolated_migration_verification__';
  ensure(!Object.hasOwn(loaded, sentinel), 'TEST_FIELD_ALREADY_EXISTS');
  for (let index = 1; index <= 20; index++) {
    loaded = { ...loaded, [sentinel]: index };
    await measured('metadata-save-' + index, () => storage.saveWorkspace(loaded));
    const saved = await storedState();
    ensure(saved.state[sentinel] === index, 'METADATA_UPDATE_NOT_SAVED');
  }
  const recent = writes.slice(start);
  report.smallUpdateWrites = {
    metadata: recent.filter(write => write.store === 'workspace').length,
    largeValues: recent.filter(write => write.store === 'workspace-values').length,
    maxSynchronousPutMs: Math.max(0, ...recent.map(write => write.durationMs)),
  };
  ensure(report.smallUpdateWrites.metadata === 20 && report.smallUpdateWrites.largeValues === 0, 'SMALL_UPDATE_REWROTE_LARGE_VALUES');
  report.checks.push('20 small updates saved durably without rewriting large values');
  const { [sentinel]: removed, ...clean } = loaded;
  loaded = null;
  await measured('restore-original-fields', () => storage.saveWorkspace(clean));
  const final = await measured('final-reload', () => storage.loadWorkspace());
  await measured('final-full-compare', () => sameFields(original, final));
  report.checks.push('Test field removed and every original field verified again');
  report.state = 'complete';
})().catch(error => { report.state = 'failed'; report.failedStage = stage; report.errorCode = /^[A-Z_]+$/.test(error.message) ? error.message : error.name; })
.finally(() => { IDBObjectStore.prototype.put = originalPut; });
`;
const timeout = setTimeout(async () => {
  report.failedStage = stage; report.errorCode = 'TIMEOUT';
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report)); app.exit(1);
}, 600000);
app.whenReady().then(async () => {
  await fs.mkdir(fixtureRoot, { recursive: true });
  // Exactly the named static backup subtree is copied. Never copy credentials,
  // Local State, Preferences, installed APPDATA, or the rest of the old profile.
  await checkpoint('copy-backup');
  report.backup = await byteCount(backup);
  const copyStarted = performance.now();
  await fs.cp(backup, path.join(profile, 'IndexedDB'), { recursive: true, errorOnExist: true, force: false });
  report.copyMs = Math.round(performance.now() - copyStarted);
  await checkpoint('compile-fixture');
  const { transformWithEsbuild } = await import('vite');
  for (const name of ['storage', 'workspaceCodec', 'latestWriter']) {
    const source = await fs.readFile(path.join(root, 'src', name + '.ts'), 'utf8');
    const compiled = await transformWithEsbuild(source, name + '.ts', { format: 'esm', target: 'es2022' });
    await fs.writeFile(path.join(fixtureRoot, name + '.js'), compiled.code.replace(/(['"])\.\/(latestWriter|workspaceCodec)\1/g, '$1./$2.js$1'));
  }
  await fs.writeFile(path.join(fixtureRoot, 'migration-qa.js'), fixture);
  await fs.writeFile(path.join(fixtureRoot, 'index.html'), '<!doctype html><html><meta charset="utf-8"><title>Isolated workspace migration verification</title><body><p>Isolated storage verification</p><script type="module" src="/migration-qa.js"></script></body></html>');
  const { desktopHandler, APP_URL } = await import('../desktop/protocol.mjs');
  protocol.handle('twin-stars', desktopHandler(fixtureRoot));
  win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', event => { if (event.level === 'error') report.consoleErrorCount++; });
  win.webContents.on('render-process-gone', () => { report.rendererStopped = true; });
  win.webContents.session.webRequest.onBeforeRequest((details, done) => {
    const blocked = !details.url.startsWith(APP_URL) || new URL(details.url).pathname.startsWith('/api/');
    if (blocked) report.blockedExternalRequests++;
    done({ cancel: blocked });
  });
  await checkpoint('run-fixture');
  await win.loadURL(APP_URL);
  const deadline = Date.now() + 480000;
  while (Date.now() < deadline) {
    const result = await win.webContents.executeJavaScript('window.migrationReport || null');
    if (result?.stage && result.stage !== stage) await checkpoint(result.stage);
    if (result && result.state !== 'running') { report.result = result; break; }
    await delay(100);
  }
  report.ok = report.result?.state === 'complete' && report.consoleErrorCount === 0 && report.blockedExternalRequests === 0;
  if (!report.ok) report.failedStage = stage;
}).catch(error => { report.failedStage = stage; report.errorCode = error.name; }).finally(async () => {
  clearTimeout(timeout);
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  win?.destroy(); app.exit(report.ok ? 0 : 1);
});
