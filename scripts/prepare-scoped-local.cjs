// Prepare a local candidate without changing the installed application or profile.
// Stages: --freeze, --build, --test, --package. With no flag, run all stages.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const baselinePath = 'E:/Twin Stars studio';
const original = path.join(baselinePath, 'resources/app.asar');
const expectedBaseline = 'e03f62c439bb1c5592a77afd2bdbb278a2d8a341b4a555ccf738721f10f41203';
const localBuild = 'scoped-modules-20261109-r3-0.1.59';
const prepared = path.join(root, 'build-cache/scoped-modules-local-20261109-r3');
const buildSource = path.join(prepared, 'build-source');
const source = path.join(prepared, 'app-source');
const freezePath = path.join(prepared, 'freeze.json');
const frozenDirectories = ['src', 'public', 'desktop', 'server', 'tests', 'scripts', 'docs', '.github'];
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const exists = file => fs.access(file).then(() => true, () => false);
async function hashFile(file) { const hash = crypto.createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk); return hash.digest('hex'); }
function inside(base, file) { const relative = path.relative(path.resolve(base), path.resolve(file)); return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative); }
async function writeJson(file, value) { await fs.writeFile(file, JSON.stringify(value, null, 2)); }
async function filesUnder(directory, prefix = '') {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    assert(!entry.isSymbolicLink(), 'Unexpected source link: ' + entry.name);
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...await filesUnder(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}
async function originalMetadata() {
  assert.equal(await hashFile(original), expectedBaseline, 'Installed baseline changed; stop and re-review it.');
  const metadata = JSON.parse(asar.extractFile(original, 'package.json'));
  assert.equal(metadata.version, '0.1.59');
  return metadata;
}
async function freeze() {
  const metadata = await originalMetadata();
  const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(packageJson.version, '0.1.59', 'This local-only update must retain the installed public version.');
  assert.deepEqual(packageJson.dependencies, metadata.dependencies, 'Runtime dependencies changed; full packaging is required.');
  await fs.mkdir(prepared); // Never overwrite an existing preparation or candidate.
  await fs.mkdir(buildSource);
  const rootFiles = (await fs.readdir(root)).filter(name => /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[^/]*\.json|vite\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s|electron-builder[^/]*\.(?:json|ya?ml|[cm]?js)|index\.html)$/.test(name));
  const files = [...rootFiles];
  for (const directory of frozenDirectories) if (await exists(path.join(root, directory))) files.push(...(await filesUnder(path.join(root, directory))).map(file => directory + '/' + file));
  const snapshotHashes = {};
  for (const relative of files.sort()) {
    const bytes = await fs.readFile(path.join(root, relative));
    await fs.mkdir(path.dirname(path.join(buildSource, relative)), { recursive: true });
    await fs.writeFile(path.join(buildSource, relative), bytes);
    snapshotHashes[relative] = digest(bytes);
  }
  // Detect edits during collection; do not silently build a mixed revision.
  for (const [relative, hash] of Object.entries(snapshotHashes)) assert.equal(await hashFile(path.join(root, relative)), hash, 'Source changed during freeze: ' + relative);
  for (const directory of frozenDirectories) if (await exists(path.join(root, directory))) assert.deepEqual((await filesUnder(path.join(root, directory))).map(file => directory + '/' + file), Object.keys(snapshotHashes).filter(file => file.startsWith(directory + '/')).sort(), 'Source file set changed during freeze: ' + directory);
  const resourceLinks = [];
  for (const directory of ['node_modules', 'resources']) if (await exists(path.join(root, directory))) {
    await fs.symlink(path.join(root, directory), path.join(buildSource, directory), 'junction');
    resourceLinks.push({ path: directory, target: path.join(root, directory), usage: 'read-only build/test dependency' });
  }
  const report = { localBuild, originalAsarSha256: expectedBaseline, installedVersion: metadata.version, baselinePath, buildSource, snapshotHashes, resourceLinks, frozenAt: new Date().toISOString() };
  await writeJson(freezePath, report);
  console.log(JSON.stringify({ stage: 'freeze', ok: true, files: files.length, buildSource, freezeManifestSha256: await hashFile(freezePath) }));
}
async function frozen() {
  const manifest = JSON.parse(await fs.readFile(freezePath, 'utf8'));
  assert.equal(manifest.localBuild, localBuild);
  assert.equal(manifest.originalAsarSha256, expectedBaseline);
  for (const [relative, hash] of Object.entries(manifest.snapshotHashes)) assert.equal(await hashFile(path.join(buildSource, relative)), hash, 'Frozen source changed: ' + relative);
  return { manifest, freezeManifestSha256: await hashFile(freezePath) };
}
async function tool(relative, args, log) {
  const handle = await fs.open(log, 'w');
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(root, 'node_modules', relative), ...args], { cwd: buildSource, windowsHide: true, stdio: ['ignore', handle.fd, handle.fd] });
      child.once('error', reject); child.once('exit', code => resolve(code ?? 1));
    });
  } finally { await handle.close(); }
}
async function build() {
  const { freezeManifestSha256 } = await frozen(), startedAt = new Date().toISOString();
  let exitCode = await tool('typescript/bin/tsc', ['-b'], path.join(prepared, 'typecheck.log'));
  if (!exitCode) exitCode = await tool('vite/bin/vite.js', ['build'], path.join(prepared, 'build.log'));
  await frozen();
  const report = { ok: exitCode === 0, exitCode, freezeManifestSha256, startedAt, completedAt: new Date().toISOString() };
  await writeJson(path.join(prepared, 'build-report.json'), report); console.log(JSON.stringify({ stage: 'build', ...report }));
  assert(report.ok, 'Snapshot build failed; inspect typecheck.log/build.log.');
}
async function test() {
  const { freezeManifestSha256 } = await frozen(), startedAt = new Date().toISOString();
  const resultsPath = path.join(prepared, 'test-results.json');
  const exitCode = await tool('vitest/vitest.mjs', ['run', '--pool=threads', '--maxWorkers=2', '--minWorkers=1', '--exclude', '**/build-cache/**', '--exclude', '**/release/**', '--exclude', '**/resources/**', '--reporter=default', '--reporter=json', '--outputFile=' + resultsPath], path.join(prepared, 'test.log'));
  await frozen();
  const results = await exists(resultsPath) ? JSON.parse(await fs.readFile(resultsPath, 'utf8')) : {};
  const report = { ok: exitCode === 0 && results.success === true, exitCode, freezeManifestSha256, startedAt, completedAt: new Date().toISOString(), total: results.numTotalTests, passed: results.numPassedTests, failed: results.numFailedTests, testResultsSha256: await exists(resultsPath) ? await hashFile(resultsPath) : null };
  await writeJson(path.join(prepared, 'test-report.json'), report); console.log(JSON.stringify({ stage: 'test', ...report }));
  assert(report.ok, 'Snapshot tests failed; inspect test.log/test-results.json.');
}
async function packageCandidate() {
  const { manifest, freezeManifestSha256 } = await frozen();
  const metadata = await originalMetadata();
  assert(!(await exists(path.join(prepared, 'source.json'))), 'A reviewed candidate must not be overwritten.');
  assert(!(await exists(source)), 'A partial package exists; inspect it before retrying.');
  const buildReport = JSON.parse(await fs.readFile(path.join(prepared, 'build-report.json'), 'utf8'));
  const testReport = JSON.parse(await fs.readFile(path.join(prepared, 'test-report.json'), 'utf8'));
  for (const report of [buildReport, testReport]) { assert(report.ok && report.exitCode === 0, 'Build/tests must pass before packaging.'); assert.equal(report.freezeManifestSha256, freezeManifestSha256); }
  assert.equal(await hashFile(path.join(prepared, 'test-results.json')), testReport.testResultsSha256);
  const snapshotPackage = JSON.parse(await fs.readFile(path.join(buildSource, 'package.json'), 'utf8'));
  assert.deepEqual(snapshotPackage.dependencies, metadata.dependencies);
  asar.extractAll(original, source);
  const sourceHashes = {};
  for (const directory of ['dist', 'desktop', 'server']) {
    const destination = path.resolve(source, directory);
    assert(inside(source, destination) && inside(prepared, destination), 'Unsafe package replacement path.');
    await fs.rm(destination, { recursive: true, force: true });
    for (const file of await filesUnder(path.join(buildSource, directory))) {
      const relative = directory + '/' + file, bytes = await fs.readFile(path.join(buildSource, relative));
      sourceHashes[relative] = digest(bytes);
      await fs.mkdir(path.dirname(path.join(source, relative)), { recursive: true });
      await fs.writeFile(path.join(source, relative), bytes);
    }
  }
  metadata.localBuild = localBuild;
  await writeJson(path.join(source, 'package.json'), metadata);
  const modules = new Set();
  function scan(node, name = '', unpacked = false) {
    unpacked ||= !!node.unpacked;
    if (node.files) for (const [key, child] of Object.entries(node.files)) scan(child, name ? name + '/' + key : key, unpacked);
    else if (unpacked) { const parts = name.split('/'); assert.equal(parts[0], 'node_modules'); modules.add(parts.slice(0, parts[1].startsWith('@') ? 3 : 2).join('/')); }
  }
  scan(asar.getRawHeader(original).header);
  const archive = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(source, archive, { unpackDir: '{' + [...modules].join(',') + '}' });
  const unpacked = await filesUnder(archive + '.unpacked');
  assert.deepEqual(unpacked, await filesUnder(original + '.unpacked'));
  for (const file of unpacked) assert.equal(await hashFile(path.join(archive + '.unpacked', file)), await hashFile(path.join(original + '.unpacked', file)), 'Native dependency changed: ' + file);
  for (const [relative, hash] of Object.entries(sourceHashes)) assert.equal(digest(asar.extractFile(archive, path.normalize(relative))), hash, 'Packed content mismatch: ' + relative);
  await originalMetadata(); await frozen();
  const candidate = path.join(prepared, 'candidate');
  assert(!(await exists(candidate)), 'Candidate already exists.');
  await fs.cp(baselinePath, candidate, { recursive: true });
  await fs.copyFile(archive, path.join(candidate, 'resources/app.asar'));
  assert.equal(await hashFile(path.join(candidate, 'resources/app.asar')), await hashFile(archive));
  const result = { originalAsarSha256: expectedBaseline, installedVersion: metadata.version, localBuild, baselinePath, source: buildSource, buildSource, sourceHashes, snapshotHashes: manifest.snapshotHashes, freezeManifestSha256, snapshotCreatedAt: manifest.frozenAt, buildStartedAt: buildReport.startedAt, buildCompletedAt: buildReport.completedAt, unpackedFilesVerified: unpacked.length, asarSha256: await hashFile(archive), createdAt: new Date().toISOString() };
  await writeJson(path.join(prepared, 'source.json'), result);
  console.log(JSON.stringify({ stage: 'package', ok: true, prepared, candidate, localBuild, asarSha256: result.asarSha256, unpackedFilesVerified: unpacked.length }));
}
async function main() {
  const stages = { '--freeze': freeze, '--build': build, '--test': test, '--package': packageCandidate };
  const argument = process.argv[2];
  if (argument) { assert(stages[argument], 'Unknown stage: ' + argument); await stages[argument](); }
  else { await freeze(); await build(); await test(); await packageCandidate(); }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
