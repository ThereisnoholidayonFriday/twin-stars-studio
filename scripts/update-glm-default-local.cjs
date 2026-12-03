// User-authorized local update only. No release, upload, forced termination,
// dependency replacement or profile mutation. Every stage fails closed.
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
const prepared = path.join(root, 'build-cache/glm-default-local-20261120-r2');
const installation = 'E:\\Twin Stars studio';
const archive = path.join(installation, 'resources/app.asar');
const profile = path.join(process.env.APPDATA, 'Twin Stars Studio');
const backup = path.join(prepared, 'backup');
const localBuild = 'glm-default-reading-20261120';
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const json = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));
const read = async name => JSON.parse(await fs.readFile(path.join(prepared, name), 'utf8'));
const extract = (file, name) => asar.extractFile(file, path.normalize(name));
async function hash(file) { const h = crypto.createHash('sha256'); for await (const part of createReadStream(file)) h.update(part); return h.digest('hex'); }
async function files(dir, prefix = '') {
  const result = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    assert(!e.isSymbolicLink(), 'Unexpected link in copied data');
    const relative = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) result.push(...await files(path.join(dir, e.name), relative));
    else if (e.isFile()) result.push(relative);
  }
  return result.sort();
}
function entries(file) {
  const result = new Map();
  function visit(node, name = '', unpacked = false) {
    unpacked ||= !!node.unpacked;
    if (node.files) for (const [key, value] of Object.entries(node.files)) visit(value, name ? name + '/' + key : key, unpacked);
    else result.set(name, { ...node, unpacked });
  }
  visit(asar.getRawHeader(file).header); return result;
}
function stopped() {
  const count = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-Process | Where-Object { $_.ProcessName -eq 'Twin Stars Studio' }).Count"], { encoding: 'utf8', windowsHide: true }).trim();
  assert.equal(count, '0', 'Client must be saved and fully exited.');
}
async function checkedPaths() {
  for (const dir of [installation, profile, prepared]) assert.equal((await fs.realpath(dir)).toLowerCase(), path.resolve(dir).toLowerCase());
}
async function pool(items, work) {
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < items.length) await work(items[next++]); }));
}
async function prepare() {
  await fs.mkdir(prepared);
  const baselineHash = await hash(archive), metadata = JSON.parse(extract(archive, 'package.json'));
  const workspace = JSON.parse(await fs.readFile(path.join(root, 'package.json')));
  assert.equal(metadata.version, workspace.version);
  assert.deepEqual(metadata.dependencies, workspace.dependencies, 'Dependencies changed; full packaging required.');
  const tests = await fs.readFile(path.join(root, 'build-cache/glm-default-final-tests.log'), 'utf8');
  assert(/210 passed \(210\)/.test(tests) && /1793 passed \(1793\)/.test(tests));
  assert((await fs.readFile(path.join(root, 'build-cache/glm-default-build.log'), 'utf8')).includes('built in'));
  const appSource = path.join(prepared, 'app-source');
  await fs.mkdir(appSource); asar.extractAll(archive, appSource);
  const original = entries(archive), sourceHashes = {};
  for (const dir of ['desktop', 'server', 'dist']) {
    const target = path.resolve(appSource, dir);
    assert.equal(path.dirname(target), appSource);
    await fs.rm(target, { recursive: true, force: true });
    await fs.cp(path.join(root, dir), target, { recursive: true });
    for (const rel of await files(target)) sourceHashes[dir + '/' + rel] = await hash(path.join(target, rel));
  }
  metadata.localBuild = localBuild;
  await json(path.join(appSource, 'package.json'), metadata);
  const unpackModules = new Set();
  for (const [name, e] of original) if (e.unpacked) {
    const parts = name.split('/'); assert.equal(parts[0], 'node_modules');
    unpackModules.add(parts.slice(0, parts[1].startsWith('@') ? 3 : 2).join('/'));
  }
  const candidateArchive = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(appSource, candidateArchive, { unpackDir: '{' + [...unpackModules].join(',') + '}' });
  const packed = entries(candidateArchive);
  const retained = name => !/^(desktop|server|dist)\//.test(name) && name !== 'package.json';
  assert.deepEqual([...packed.keys()].filter(retained).sort(), [...original.keys()].filter(retained).sort());
  for (const [name, before] of original) if (retained(name)) {
    assert.equal(packed.get(name).link, before.link);
    assert.equal(packed.get(name).unpacked, before.unpacked);
    if (!before.link) assert.equal(digest(extract(candidateArchive, name)), digest(extract(archive, name)), 'Retained package content changed: ' + name);
  }
  for (const [name, value] of Object.entries(sourceHashes)) {
    assert.equal(await hash(path.join(root, name)), value, 'Workspace changed during packaging: ' + name);
    assert.equal(digest(extract(candidateArchive, name)), value);
  }
  const unpacked = await files(archive + '.unpacked');
  assert.deepEqual(await files(candidateArchive + '.unpacked'), unpacked);
  await pool(unpacked, async name => assert.equal(await hash(path.join(candidateArchive + '.unpacked', name)), await hash(path.join(archive + '.unpacked', name))));
  const candidate = path.join(prepared, 'candidate'); await fs.mkdir(candidate);
  for (const e of await fs.readdir(installation, { withFileTypes: true })) {
    if (e.name === 'resources') continue;
    assert(!e.isSymbolicLink());
    await fs.cp(path.join(installation, e.name), path.join(candidate, e.name), { recursive: true });
  }
  await fs.mkdir(path.join(candidate, 'resources'));
  for (const e of await fs.readdir(path.join(installation, 'resources'), { withFileTypes: true })) {
    if (e.name === 'app.asar') continue;
    const from = path.join(installation, 'resources', e.name), to = path.join(candidate, 'resources', e.name);
    if (e.isDirectory()) await fs.symlink(from, to, 'junction'); else await fs.copyFile(from, to);
  }
  await fs.copyFile(candidateArchive, path.join(candidate, 'resources/app.asar'));
  assert.equal(await hash(archive), baselineHash);
  const report = { ok: true, version: metadata.version, localBuild, originalAsarSha256: baselineHash, asarSha256: await hash(candidateArchive), executableSha256: await hash(path.join(installation, 'Twin Stars Studio.exe')), candidate, sourceHashes, unpackedFiles: unpacked.length, createdAt: new Date().toISOString() };
  await json(path.join(prepared, 'package-check.json'), report);
  console.log(JSON.stringify({ stage: 'prepare', ok: true, localBuild, files: Object.keys(sourceHashes).length, unpackedFiles: unpacked.length, asarSha256: report.asarSha256 }));
}
async function makeBackup() {
  await checkedPaths(); stopped();
  const packaged = await read('package-check.json'); assert.equal(await hash(archive), packaged.originalAsarSha256);
  await fs.mkdir(backup); await fs.mkdir(path.join(backup, 'profile'));
  const names = await files(profile), records = {}; let bytes = 0, count = 0;
  await pool(names, async relative => {
    const from = path.join(profile, relative), to = path.join(backup, 'profile', relative), before = await fs.stat(from);
    await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(from, to);
    const [a, b] = await Promise.all([hash(from), hash(to)]); assert.equal(a, b);
    const after = await fs.stat(from); assert.equal(before.size, after.size); assert.equal(before.mtimeMs, after.mtimeMs);
    records[relative] = { sha256: b, bytes: after.size, mtimeMs: after.mtimeMs }; bytes += after.size;
    if (++count % 4000 === 0) console.log(JSON.stringify({ stage: 'backup', copied: count, total: names.length }));
  });
  stopped(); assert.deepEqual(await files(profile), names);
  await fs.copyFile(archive, path.join(backup, 'app.asar'));
  assert.equal(await hash(path.join(backup, 'app.asar')), packaged.originalAsarSha256);
  const report = { ok: true, originalAsarSha256: packaged.originalAsarSha256, profile, files: names.length, bytes, records, completedAt: new Date().toISOString() };
  await json(path.join(backup, 'backup-manifest.json'), report);
  console.log(JSON.stringify({ stage: 'backup', ok: true, files: names.length, bytes, backup }));
}
async function smoke(installed = false) {
  require('./lib/electron-smoke-runner.cjs').assertElectronTestHost();
  const packaged = await read('package-check.json'), output = path.join(prepared, installed ? 'installed-smoke' : 'candidate-smoke');
  const client = installed ? installation : packaged.candidate;
  stopped();
  assert.equal(await hash(path.join(client, 'resources/app.asar')), packaged.asarSha256);
  await fs.mkdir(output);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const out = await fs.open(path.join(output, 'stdout.log'), 'w'), err = await fs.open(path.join(output, 'stderr.log'), 'w');
  const code = await new Promise((resolve, reject) => {
    const child = spawn(path.join(client, 'Twin Stars Studio.exe'), ['--smoke-test', '--smoke-output=' + output], { env, windowsHide: true, stdio: ['ignore', out.fd, err.fd] });
    const timer = setTimeout(() => { child.kill(); reject(Error('Candidate smoke timed out')); }, 120000);
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('exit', value => { clearTimeout(timer); resolve(value); });
  }).finally(async () => { await out.close(); await err.close(); });
  const report = JSON.parse(await fs.readFile(path.join(output, 'report.json')));
  assert.equal(code, 0); assert.equal(report.ok, true); assert.equal(report.appVersion, packaged.version); assert.equal(report.packaged, true);
  assert.equal(await hash(path.join(client, 'resources/app.asar')), packaged.asarSha256);
  await json(path.join(prepared, installed ? 'installed-smoke-check.json' : 'smoke-check.json'), { ok: true, exitCode: code, asarSha256: packaged.asarSha256, reportSha256: await hash(path.join(output, 'report.json')), completedAt: new Date().toISOString() });
  console.log(JSON.stringify({ stage: installed ? 'installed-smoke' : 'smoke', ok: true, exitCode: code, version: report.appVersion }));
}
async function install() {
  await checkedPaths(); stopped();
  const packaged = await read('package-check.json'), smoke = await read('smoke-check.json'), saved = await read('backup/backup-manifest.json');
  assert(packaged.ok && smoke.ok && saved.ok); assert.equal(smoke.asarSha256, packaged.asarSha256);
  assert.equal(await hash(archive), packaged.originalAsarSha256); assert.equal(await hash(path.join(backup, 'app.asar')), packaged.originalAsarSha256);
  assert.equal(await hash(path.join(prepared, 'app.asar')), packaged.asarSha256);
  assert.equal(await hash(path.join(installation, 'Twin Stars Studio.exe')), packaged.executableSha256);
  assert.deepEqual(await files(profile), Object.keys(saved.records).sort());
  await pool(Object.entries(saved.records), async ([relative, record]) => {
    assert.equal(await hash(path.join(profile, relative)), record.sha256, 'Current profile changed');
    assert.equal(await hash(path.join(backup, 'profile', relative)), record.sha256, 'Backup changed');
  });
  stopped();
  const staging = path.join(path.dirname(archive), 'app.asar.glm-local-' + crypto.randomUUID() + '.tmp');
  assert.equal(path.dirname(staging), path.dirname(archive));
  await fs.copyFile(path.join(prepared, 'app.asar'), staging); assert.equal(await hash(staging), packaged.asarSha256);
  stopped(); assert.equal(await hash(archive), packaged.originalAsarSha256);
  await fs.rename(staging, archive); assert.equal(await hash(archive), packaged.asarSha256);
  const report = { ok: true, version: packaged.version, localBuild, asarSha256: packaged.asarSha256, backup, profileFiles: saved.files, profileBytes: saved.bytes, restarted: false, completedAt: new Date().toISOString() };
  await json(path.join(prepared, 'installation-report.json'), report); console.log(JSON.stringify(report));
}
const stages = { '--prepare': prepare, '--backup': makeBackup, '--smoke': smoke, '--install': install, '--verify-installed': () => smoke(true) };
(async () => { assert(stages[process.argv[2]]); await stages[process.argv[2]](); })().catch(error => { console.error(error.stack); process.exitCode = 1; });
