// Explicit local replacement only. Never publishes, terminates apps, or starts production work.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const prepared = path.join(root, 'build-cache/workspace-memory-local-20261119-r2');
const installation = 'E:\\Twin Stars studio';
const archive = path.join(installation, 'resources/app.asar');
const profile = path.join(process.env.APPDATA, 'Twin Stars Studio');
const backup = path.join(prepared, 'backup');
const expected = '37b02a519dcf75dfc744b1be1951f95587fd1c6afbbfeb21f277d5a2ccdf71fb';
async function hash(file) { const h = crypto.createHash('sha256'); for await (const chunk of createReadStream(file)) h.update(chunk); return h.digest('hex'); }
const json = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));
async function list(dir, prefix = '') {
  const found = [];
  for (const item of await fs.readdir(dir, { withFileTypes: true })) {
    assert(!item.isSymbolicLink(), 'Unexpected profile link: ' + item.name);
    const rel = prefix ? prefix + '/' + item.name : item.name;
    if (item.isDirectory()) found.push(...await list(path.join(dir, item.name), rel)); else if (item.isFile()) found.push(rel);
  }
  return found.sort();
}
function stopped() {
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-Process | Where-Object { $_.ProcessName -like '*Twin*' }).Count"], { encoding: 'utf8', windowsHide: true }).trim();
  assert.equal(output, '0', 'Twin Stars is running. Save and fully exit before replacement.');
}
async function paths() {
  assert.equal((await fs.realpath(installation)).toLowerCase(), installation.toLowerCase());
  assert.equal((await fs.realpath(profile)).toLowerCase(), path.resolve(profile).toLowerCase());
  assert.equal((await fs.realpath(prepared)).toLowerCase(), prepared.toLowerCase());
  stopped();
}
async function pool(items, action) {
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < items.length) { const item = items[next++]; await action(item); } }));
}
async function makeBackup() {
  await paths(); assert.equal(await hash(archive), expected);
  await fs.mkdir(backup); await fs.mkdir(path.join(backup, 'profile'));
  const names = await list(profile), records = {};
  let done = 0, bytes = 0;
  await pool(names, async relative => {
    const from = path.join(profile, relative), to = path.join(backup, 'profile', relative);
    const before = await fs.stat(from);
    await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(from, to);
    const [actual, saved] = await Promise.all([hash(from), hash(to)]);
    assert.equal(actual, saved, 'Profile backup mismatch: ' + relative);
    const after = await fs.stat(from);
    assert.equal(before.size, after.size); assert.equal(before.mtimeMs, after.mtimeMs);
    records[relative] = { sha256: saved, bytes: after.size, mtimeMs: after.mtimeMs }; bytes += after.size;
    if (++done % 2000 === 0) console.log(JSON.stringify({ stage: 'backup', filesCopied: done, total: names.length }));
  });
  stopped(); assert.deepEqual(await list(profile), names);
  for (const [relative, record] of Object.entries(records)) {
    const stat = await fs.stat(path.join(profile, relative)); assert.equal(stat.size, record.bytes); assert.equal(stat.mtimeMs, record.mtimeMs);
  }
  await fs.copyFile(archive, path.join(backup, 'app.asar'));
  const executable = 'Twin Stars Studio.exe'; await fs.copyFile(path.join(installation, executable), path.join(backup, executable));
  assert.equal(await hash(path.join(backup, 'app.asar')), expected);
  const executableSha256 = await hash(path.join(installation, executable)); assert.equal(await hash(path.join(backup, executable)), executableSha256);
  const report = { ok: true, profile, backup, files: names.length, bytes, records, originalAsarSha256: expected, executableSha256, completedAt: new Date().toISOString() };
  await json(path.join(backup, 'backup-manifest.json'), report);
  console.log(JSON.stringify({ stage: 'backup', ok: true, backup, files: names.length, bytes }));
}
async function install() {
  await paths();
  const source = JSON.parse(await fs.readFile(path.join(prepared, 'source.json')));
  const smoke = JSON.parse(await fs.readFile(path.join(prepared, 'candidate-check/report.json')));
  const acceptance = JSON.parse(await fs.readFile(path.join(prepared, 'candidate-smoke-result.json')));
  const memoryCheck = JSON.parse(await fs.readFile(path.join(prepared, 'build-source/build-cache/material-memory-smoke/report.json')));
  const saved = JSON.parse(await fs.readFile(path.join(backup, 'backup-manifest.json')));
  const realData = JSON.parse(await fs.readFile(path.join(root, 'build-cache/workspace-memory-20261119/fixed-storage/report.json')));
  const interaction = JSON.parse(await fs.readFile(path.join(root, 'build-cache/workspace-memory-20261119/interactive-application/report.json')));
  assert(realData.passed && realData.exitCode === 0 && realData.modelCalls === 0);
  assert.equal(realData.cases.find(c => c.name === 'original-files-verified').files, 1555);
  assert(interaction.passed && interaction.exitCode === 0 && interaction.modelCalls === 0);
  assert.equal(interaction.cases.find(c => c.name === 'gallery-open').decoded, true);
  assert.equal(interaction.cases.find(c => c.name === 'materials-open').images, 60);
  assert.equal(interaction.cases.find(c => c.name === 'canvas-open').open, true);
  assert(source.ok && smoke.ok && acceptance.ok && acceptance.exitCode === 0 && saved.ok);
  assert(memoryCheck.passed && memoryCheck.exitCode === 0 && memoryCheck.cases.length === 9 && memoryCheck.modelCalls === 0);
  assert.equal(acceptance.asarSha256, source.asarSha256);
  assert.equal(acceptance.reportSha256, await hash(path.join(prepared, 'candidate-check/report.json')));
  assert.equal(await hash(archive), expected); assert.equal(saved.originalAsarSha256, expected);
  assert.equal(await hash(path.join(backup, 'app.asar')), expected);
  assert.equal(await hash(path.join(prepared, 'app.asar')), source.asarSha256);
  assert.equal(await hash(path.join(installation, 'Twin Stars Studio.exe')), saved.executableSha256);
  assert.deepEqual(await list(profile), Object.keys(saved.records).sort());
  // Validate both current data and the recoverable copy immediately before replacing code.
  await pool(Object.keys(saved.records), async relative => {
    const [a, b] = await Promise.all([hash(path.join(profile, relative)), hash(path.join(backup, 'profile', relative))]);
    assert.equal(a, saved.records[relative].sha256, 'Current profile changed'); assert.equal(b, a, 'Backup changed');
  });
  stopped();
  const staging = archive + '.material-memory-' + crypto.randomUUID() + '.tmp';
  assert.equal(path.dirname(staging), path.dirname(archive));
  await fs.copyFile(path.join(prepared, 'app.asar'), staging);
  assert.equal(await hash(staging), source.asarSha256); stopped(); assert.equal(await hash(archive), expected);
  // Same-directory replacement; if Windows refuses, the existing client remains in place.
  await fs.rename(staging, archive);
  assert.equal(await hash(archive), source.asarSha256);
  const report = { ok: true, installedVersion: source.installedVersion, localBuild: source.localBuild, asarSha256: source.asarSha256, backup, profileFiles: saved.files, profileBytes: saved.bytes, restarted: false, completedAt: new Date().toISOString() };
  await json(path.join(prepared, 'installation-report.json'), report); console.log(JSON.stringify(report));
}
(async () => { if (process.argv[2] === '--backup') await makeBackup(); else { assert.equal(process.argv[2], '--install'); await install(); } })().catch(error => { console.error(error.stack); process.exitCode = 1; });
