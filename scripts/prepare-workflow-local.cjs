// Backend-only local update: preserve the currently installed UI and runtime.
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createReadStream } = require('node:fs'), { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..'), prepared = path.join(root, 'build-cache/workflow-local-20261111-r1');
const baseline = 'E:/Twin Stars studio', original = path.join(baseline, 'resources/app.asar');
const expectedBaseline = 'b6a1ed25fb33b3a3fef195c75b45bcf657062ecec1e2ad982c73f714df402886';
const localBuild = 'ios-interface-20261111-r1+workflow-opt-r1';
const overlays = ['agent-process', 'agent-tasks', 'call-ledger', 'delivery-package', 'learning-runtime', 'material-service', 'review-session', 'run-display-cache', 'skill-runner', 'studio-models', 'studio-services', 'bounded-work', 'control-page-budget', 'generation-flights', 'input-artifact', 'source-observer', 'source-text-cache', 'text-recovery'].map(n => 'desktop/' + n + '.cjs');
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
const extract = (file, name) => asar.extractFile(file, path.normalize(name));
const json = (file, data) => fs.writeFile(file, JSON.stringify(data, null, 2));
async function hash(file) { const h = crypto.createHash('sha256'); for await (const c of createReadStream(file)) h.update(c); return h.digest('hex'); }
function archiveFiles(archive) {
  const result = new Map();
  function visit(node, name = '', unpacked = false) {
    unpacked ||= !!node.unpacked;
    if (node.files) for (const [k, v] of Object.entries(node.files)) visit(v, name ? name + '/' + k : k, unpacked);
    else result.set(name, { ...node, unpacked });
  }
  visit(asar.getRawHeader(archive).header); return result;
}
async function main() {
  assert.equal(await hash(original), expectedBaseline, 'Installed application changed; prepare against the new baseline.');
  const metadata = JSON.parse(extract(original, 'package.json'));
  assert.equal(metadata.version, '0.1.63'); assert.equal(metadata.localBuild, 'ios-interface-20261111-r1');
  const oldFiles = archiveFiles(original), sourceHashes = {};
  // All unchanged backend dependencies must match the source used by the passing tests.
  for (const [name, info] of oldFiles) if (/^(desktop|server)\//.test(name) && !overlays.includes(name) && !info.link) {
    const installedText = extract(original, name).toString('utf8').replace(/\r\n/g, '\n');
    const testedText = (await fs.readFile(path.join(root, name), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(digest(installedText), digest(testedText), 'Untested runtime mismatch: ' + name);
  }
  await fs.mkdir(prepared, { recursive: true }); const appSource = path.join(prepared, 'app-source'); await fs.mkdir(appSource, { recursive: true });
  assert.deepEqual(await fs.readdir(appSource), [], 'Preparation source already populated');
  assert.deepEqual(await fs.readdir(prepared), ['app-source'], 'Preparation directory already contains evidence');
  asar.extractAll(original, appSource);
  for (const name of overlays) {
    sourceHashes[name] = await hash(path.join(root, name));
    await fs.copyFile(path.join(root, name), path.join(appSource, name));
    assert.equal(await hash(path.join(appSource, name)), sourceHashes[name]);
  }
  const validation = {};
  for (const name of ['workflow-optimization-final-full.log', 'workflow-optimization-final-build.log', 'workflow-optimization-final-smoke.log']) validation[name] = await hash(path.join(root, 'build-cache', name));
  assert.match(await fs.readFile(path.join(root, 'build-cache/workflow-optimization-final-full.log'), 'utf8'), /1170 passed/);
  const freeze = { localBuild, installedVersion: metadata.version, originalAsarSha256: expectedBaseline, sourceHashes, validation, frozenAt: new Date().toISOString() };
  await json(path.join(prepared, 'freeze.json'), freeze);
  metadata.localBuild = localBuild; await json(path.join(appSource, 'package.json'), metadata);
  const modules = new Set();
  for (const [name, info] of oldFiles) if (info.unpacked) {
    const p = name.split('/'); assert.equal(p[0], 'node_modules'); modules.add(p.slice(0, p[1].startsWith('@') ? 3 : 2).join('/'));
  }
  const archive = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(appSource, archive, { unpackDir: '{' + [...modules].join(',') + '}' });
  const newFiles = archiveFiles(archive);
  assert.deepEqual([...newFiles.keys()].sort(), [...new Set([...oldFiles.keys(), ...overlays])].sort());
  let retainedFiles = 0, retainedUIFiles = 0, unpackedFiles = 0;
  for (const [name, info] of oldFiles) {
    const after = newFiles.get(name);
    assert.equal(after.unpacked, info.unpacked, 'Unpacking changed: ' + name);
    assert.equal(after.link, info.link, 'Link changed: ' + name);
    if (info.link || overlays.includes(name) || name === 'package.json') continue;
    assert.equal(digest(extract(archive, name)), digest(extract(original, name)), 'Unrelated installed bytes changed: ' + name);
    retainedFiles++; if (name.startsWith('dist/')) retainedUIFiles++; if (info.unpacked) unpackedFiles++;
  }
  for (const [name, h] of Object.entries(sourceHashes)) {
    assert.equal(digest(extract(archive, name)), h); assert.equal(await hash(path.join(root, name)), h, 'Source changed during preparation');
  }
  assert.equal(await hash(original), expectedBaseline);
  const candidate = path.join(prepared, 'candidate'); await fs.cp(baseline, candidate, { recursive: true });
  await fs.copyFile(archive, path.join(candidate, 'resources/app.asar'));
  const asarSha256 = await hash(archive); assert.equal(await hash(path.join(candidate, 'resources/app.asar')), asarSha256);
  assert.equal(await hash(path.join(candidate, 'Twin Stars Studio.exe')), await hash(path.join(baseline, 'Twin Stars Studio.exe')));
  const record = { ...freeze, asarSha256, candidate, createdAt: new Date().toISOString() };
  await json(path.join(prepared, 'source.json'), record);
  await json(path.join(prepared, 'package-check.json'), { ok: true, ...record, retainedFiles, retainedUIFiles, unpackedFiles, overlaidModules: overlays.length, executableUnchanged: true, installedProfileUntouched: true });
  console.log(JSON.stringify({ ok: true, candidate, retainedFiles, retainedUIFiles, unpackedFiles, overlaidModules: overlays.length, asarSha256 }));
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
