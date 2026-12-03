// Local-only OOM repair: freeze HEAD, verify installed UI, then overlay only this fix.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const prepared = path.join(root, 'build-cache/workspace-memory-local-20261119-r2');
const source = path.join(prepared, 'build-source');
const baseline = 'E:/Twin Stars studio';
const original = path.join(baseline, 'resources/app.asar');
const expected = '37b02a519dcf75dfc744b1be1951f95587fd1c6afbbfeb21f277d5a2ccdf71fb';
const localBuild = 'workspace-memory-20261119-r2';
const overlays = [
  "desktop/material-images.cjs",
  "desktop/main.cjs",
  "desktop/preload.cjs",
  "desktop/renderer-recovery.cjs",
  "src/storage.ts",
  "src/workspaceHydration.ts",
  "src/workspaceHydration.test.ts",
  "src/desktopUpdates.ts",
  "src/materialImageReferences.ts",
  "src/imageDownloads.ts",
  "src/imageDownloads.test.ts",
  "tests/materialMemoryDelivery.test.mjs",
  "tests/architectureRegression.test.mjs",
  "scripts/material-memory-smoke.cjs",
  "scripts/workspace-recovery-smoke.cjs"
];
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));
const extract = (file, name) => asar.extractFile(file, path.normalize(name));
async function hash(file) { const h = crypto.createHash('sha256'); for await (const c of createReadStream(file)) h.update(c); return h.digest('hex'); }
async function files(dir, prefix = '') {
  const result = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) continue;
    const rel = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) result.push(...await files(path.join(dir, e.name), rel)); else result.push(rel);
  }
  return result.sort();
}
function entries(archive) {
  const out = new Map();
  function visit(node, name = '', unpacked = false) {
    unpacked ||= !!node.unpacked;
    if (node.files) for (const [k, v] of Object.entries(node.files)) visit(v, name ? name + '/' + k : k, unpacked);
    else out.set(name, { ...node, unpacked });
  }
  visit(asar.getRawHeader(archive).header); return out;
}
async function tool(name, args, log) {
  const handle = await fs.open(path.join(prepared, log), 'w');
  try { return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'node_modules', name), ...args], { cwd: source, windowsHide: true, stdio: ['ignore', handle.fd, handle.fd] });
    child.once('error', reject); child.once('exit', code => resolve(code ?? 1));
  }); } finally { await handle.close(); }
}
async function freeze() {
  assert.equal(await hash(original), expected);
  const previous = path.join(root, 'build-cache/material-memory-local-20261119-r1');
  const previousManifest = JSON.parse(await fs.readFile(path.join(previous, 'freeze.json')));
  await fs.mkdir(prepared); await fs.mkdir(source);
  for (const [p, h] of Object.entries(previousManifest.snapshotHashes)) {
    const from = path.join(previousManifest.buildSource, p);
    assert.equal(await hash(from), h, 'Previous frozen source changed: ' + p);
    await fs.mkdir(path.dirname(path.join(source, p)), { recursive: true });
    await fs.copyFile(from, path.join(source, p));
  }
  await fs.symlink(path.join(root, 'node_modules'), path.join(source, 'node_modules'), 'junction');
  for (const directory of ['runtime', 'ocr', 'semantic-model']) await fs.symlink(path.join(root, 'resources', directory), path.join(source, 'resources', directory), 'junction');
  // Rebuild the exact prior repair to prove this starts from the installed UI.
  assert.equal(await tool('vite/bin/vite.js', ['build'], 'baseline-build.log'), 0);
  const installed = entries(original), built = await files(path.join(source, 'dist'));
  assert.deepEqual(built.map(p => 'dist/' + p), [...installed.keys()].filter(p => p.startsWith('dist/')).sort());
  for (const p of built) assert.equal(await hash(path.join(source, 'dist', p)), digest(extract(original, 'dist/' + p)), 'Installed UI differs: ' + p);
  for (const [name] of installed) if (/^(desktop|server)\//.test(name)) assert.equal(await hash(path.join(source, name)), digest(extract(original, name)), 'Installed backend differs: ' + name);
  for (const p of overlays) { await fs.mkdir(path.dirname(path.join(source, p)), { recursive: true }); await fs.copyFile(path.join(root, p), path.join(source, p)); }
  const snapshotHashes = {};
  for (const p of await files(source)) if (!p.startsWith('dist/') && !p.endsWith('.tsbuildinfo')) snapshotHashes[p] = await hash(path.join(source, p));
  const meta = JSON.parse(extract(original, 'package.json'));
  await json(path.join(prepared, 'freeze.json'), { localBuild, installedVersion: meta.version, baseline, originalAsarSha256: expected, buildSource: source, overlays, snapshotHashes, installedUiMatchesPriorRepair: true, frozenAt: new Date().toISOString() });
  console.log(JSON.stringify({stage:'freeze',ok:true,files:Object.keys(snapshotHashes).length}));
}
async function frozen() {
  const m = JSON.parse(await fs.readFile(path.join(prepared, 'freeze.json')));
  assert.equal(await hash(original), expected);
  for (const [p, h] of Object.entries(m.snapshotHashes)) assert.equal(await hash(path.join(source, p)), h, 'Snapshot changed: ' + p);
  return m;
}
async function validate() {
  await frozen();
  assert.equal(await tool('typescript/bin/tsc', ['-b'], 'typecheck.log'), 0, 'Typecheck failed');
  assert.equal(await tool('vite/bin/vite.js', ['build'], 'build.log'), 0, 'Build failed');
  await json(path.join(prepared, 'build-report.json'), { ok: true, completedAt: new Date().toISOString() });
  const results = path.join(prepared, 'test-results.json');
  const code = await tool('vitest/vitest.mjs', ['run', '--maxWorkers=2', '--exclude', '**/build-cache/**', '--exclude', '**/release/**', '--exclude', '**/resources/**', '--reporter=default', '--reporter=json', '--outputFile=' + results], 'test.log');
  const r = JSON.parse(await fs.readFile(results));
  await json(path.join(prepared, 'test-report.json'), { ok: code === 0 && r.success, passed: r.numPassedTests, failed: r.numFailedTests, completedAt: new Date().toISOString() });
  assert.equal(code, 0, 'Tests failed'); assert(r.success); await frozen();
  console.log(JSON.stringify({ stage: 'validate', ok: true, passed: r.numPassedTests }));
}
async function pack() {
  const m = await frozen();
  for (const p of ['build-report.json', 'test-report.json']) assert(JSON.parse(await fs.readFile(path.join(prepared, p))).ok);
  const appSource = path.join(prepared, 'app-source'); await fs.mkdir(appSource); asar.extractAll(original, appSource);
  const old = entries(original), allowedRuntime = overlays.filter(p => p.startsWith('desktop/'));
  const targetDist = path.resolve(appSource, 'dist'); assert.equal(path.dirname(targetDist), appSource);
  await fs.rm(targetDist, { recursive: true }); await fs.cp(path.join(source, 'dist'), targetDist, { recursive: true });
  for (const p of allowedRuntime) await fs.copyFile(path.join(source, p), path.join(appSource, p));
  const meta = JSON.parse(extract(original, 'package.json')); meta.localBuild = localBuild; await json(path.join(appSource, 'package.json'), meta);
  const modules = new Set();
  for (const [p, e] of old) if (e.unpacked) { const parts = p.split('/'); assert.equal(parts[0], 'node_modules'); modules.add(parts.slice(0, parts[1].startsWith('@') ? 3 : 2).join('/')); }
  const archive = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(appSource, archive, { unpackDir: '{' + [...modules].join(',') + '}' });
  const current = entries(archive), allowed = new Set([...allowedRuntime, 'package.json']);
  const retained = [...old.keys()].filter(p => !p.startsWith('dist/') && !allowed.has(p));
  assert.deepEqual([...current.keys()].filter(p => !p.startsWith('dist/') && !allowed.has(p)).sort(), retained.sort());
  for (const p of retained) { assert.equal(current.get(p).link, old.get(p).link); assert.equal(current.get(p).unpacked, old.get(p).unpacked); if (!old.get(p).link) assert.equal(digest(extract(archive, p)), digest(extract(original, p)), 'Retained bytes changed: ' + p); }
  const unpacked = await files(original + '.unpacked'); assert.deepEqual(await files(archive + '.unpacked'), unpacked);
  for (const p of unpacked) assert.equal(await hash(path.join(archive + '.unpacked', p)), await hash(path.join(original + '.unpacked', p)));
  for (const p of allowedRuntime) assert.equal(digest(extract(archive, p)), await hash(path.join(source, p)));
  for (const p of await files(targetDist)) assert.equal(digest(extract(archive, 'dist/' + p)), await hash(path.join(targetDist, p)));
  const candidate = path.join(prepared, 'candidate'); await fs.cp(baseline, candidate, { recursive: true }); await fs.copyFile(archive, path.join(candidate, 'resources/app.asar'));
  await frozen(); const asarSha256 = await hash(archive);
  assert.equal(await hash(path.join(candidate, 'resources/app.asar')), asarSha256);
  const report = { ok: true, localBuild, installedVersion: meta.version, originalAsarSha256: expected, asarSha256, candidate, retainedFiles: retained.length, unpackedFiles: unpacked.length, createdAt: new Date().toISOString() };
  await json(path.join(prepared, 'source.json'), { ...m, ...report }); await json(path.join(prepared, 'package-check.json'), report); console.log(JSON.stringify(report));
}
const stages = { '--freeze': freeze, '--validate': validate, '--package': pack };
(async () => { assert(stages[process.argv[2]], 'Choose --freeze, --validate, or --package'); await stages[process.argv[2]](); })().catch(error => { console.error(error.stack); process.exitCode = 1; });
