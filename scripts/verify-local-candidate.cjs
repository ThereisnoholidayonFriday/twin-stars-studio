// Read-only package audit. Only the report is written; no app is started or installed.
// node scripts/verify-local-candidate.cjs --candidate build-cache/.../candidate
//   --baseline "E:/Twin Stars studio" --output build-cache/.../package-check.json
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) options.set(process.argv[i], process.argv[i + 1]);
const fixedSource = [
  'src/components/LocalFiles.tsx', 'src/components/ProjectMembers.css',
  'src/components/ProjectMembers.tsx', 'src/components/RunActivity.tsx',
  'src/components/SkillRunPanel.tsx', 'src/localLibrary.ts', 'src/projectFolderImport.ts',
];
const fixedRuntime = [
  'desktop/brand-documents.cjs', 'desktop/folder-reader.cjs', 'desktop/local-materials.cjs',
  'desktop/material-service.cjs', 'desktop/skill-runner.cjs', 'desktop/studio-models.cjs',
  'desktop/material-limits.cjs', 'desktop/office-archive.cjs', 'server/modelServiceError.mjs',
];
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const extractFile = (archive, name) => asar.extractFile(archive, path.normalize(name));
async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function inside(base, file) {
  const relative = path.relative(base, file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
async function filesUnder(directory, prefix = '') {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    assert(!entry.isSymbolicLink(), 'Unexpected filesystem link in package audit');
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...await filesUnder(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}
function archiveFiles(archive) {
  const files = new Map();
  function visit(node, name = '', inheritedUnpacked = false) {
    const unpacked = inheritedUnpacked || !!node.unpacked;
    if (node.files) for (const [part, child] of Object.entries(node.files)) visit(child, name ? name + '/' + part : part, unpacked);
    else files.set(name, { ...node, unpacked });
  }
  visit(asar.getRawHeader(archive).header);
  return files;
}
async function main() {
  for (const required of ['--candidate', '--baseline', '--output']) assert(options.get(required), 'Missing ' + required);
  const candidate = await fs.realpath(path.resolve(root, options.get('--candidate')));
  const baseline = await fs.realpath(path.resolve(root, options.get('--baseline')));
  const output = path.resolve(root, options.get('--output'));
  assert(inside(root, candidate), 'Candidate must be inside the workspace');
  assert(candidate.toLowerCase() !== baseline.toLowerCase(), 'Candidate must not be the installed baseline');
  assert(inside(path.join(root, 'build-cache'), output), 'Report must be inside build-cache');
  assert(!inside(candidate, output) && !inside(baseline, output), 'Report must not modify candidate or baseline');
  await fs.mkdir(path.dirname(output), { recursive: true });
  assert(inside(path.join(root, 'build-cache'), await fs.realpath(path.dirname(output))), 'Report parent must not redirect outside build-cache');
  const started = performance.now();
  const archive = path.join(candidate, 'resources/app.asar');
  const original = path.join(baseline, 'resources/app.asar');
  const metadata = JSON.parse(extractFile(archive, 'package.json'));
  const originalMetadata = JSON.parse(extractFile(original, 'package.json'));
  const sourceMetadata = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(metadata.version, '0.1.58', 'Unexpected candidate version');
  assert.equal(originalMetadata.version, '0.1.58', 'Unexpected installed baseline version');
  assert.equal(metadata.localBuild, 'material-recovery-20261109-0.1.58', 'Missing local patch identity');
  assert.deepEqual(metadata.dependencies, originalMetadata.dependencies, 'Patch changes runtime dependencies');
  assert.deepEqual(metadata.dependencies, sourceMetadata.dependencies, 'Source dependencies differ from package');
  const currentFiles = archiveFiles(archive), baselineFiles = archiveFiles(original);
  const currentDependencies = [...currentFiles.keys()].filter(name => name.startsWith('node_modules/')).sort();
  const baselineDependencies = [...baselineFiles.keys()].filter(name => name.startsWith('node_modules/')).sort();
  assert.deepEqual(currentDependencies, baselineDependencies, 'Runtime dependency file set changed');
  for (const name of currentDependencies) {
    const current = currentFiles.get(name), previous = baselineFiles.get(name);
    assert.equal(current.unpacked, previous.unpacked, 'Dependency unpacking changed: ' + name);
    assert.equal(current.link, previous.link, 'Dependency link changed: ' + name);
    assert.equal(current.size, previous.size, 'Dependency size changed: ' + name);
    if (!current.link && !current.unpacked) {
      const before = previous.integrity?.hash || digest(extractFile(original, name));
      const after = current.integrity?.hash || digest(extractFile(archive, name));
      assert.equal(after, before, 'Packed dependency changed: ' + name);
    }
  }
  const unpacked = [...currentFiles].filter(([, value]) => value.unpacked && !value.link).map(([name]) => name).sort();
  assert.deepEqual(await filesUnder(archive + '.unpacked'), unpacked, 'Candidate native files do not match ASAR unpacking map');
  assert.deepEqual(await filesUnder(original + '.unpacked'), unpacked, 'Baseline native files do not match ASAR unpacking map');
  for (const name of unpacked) assert.equal(await hashFile(path.join(archive + '.unpacked', name)), await hashFile(path.join(original + '.unpacked', name)), 'Native dependency changed: ' + name);
  const sourceHashes = {}, changedRuntime = [], staleDistAssets = [];
  const counts = {};
  for (const directory of ['desktop', 'server', 'dist']) {
    const names = await filesUnder(path.join(root, directory));
    counts[directory] = names.length;
    for (const name of names) {
      const relative = directory + '/' + name;
      assert(currentFiles.has(relative), 'Missing package source: ' + relative);
      const hash = await hashFile(path.join(root, relative));
      assert.equal(digest(extractFile(archive, relative)), hash, 'Stale package source: ' + relative);
      sourceHashes[relative] = hash;
    }
    const expected = new Set(names.map(name => directory + '/' + name));
    const extra = [...currentFiles.keys()].filter(name => name.startsWith(directory + '/') && !expected.has(name));
    // Overlay patches may retain unreferenced fingerprinted chunks from the
    // baseline. Current index.html and every freshly built chunk match above.
    for (const name of extra) {
      assert(directory === 'dist' && /^dist\/assets\/[^/]+-[\w-]+\.(?:js|css)$/.test(name), 'Unexpected stale package source: ' + name);
      staleDistAssets.push(name);
    }
  }
  for (const name of fixedRuntime) {
    assert(sourceHashes[name], 'Required runtime fix absent: ' + name);
    if (!baselineFiles.has(name) || digest(extractFile(original, name)) !== sourceHashes[name]) changedRuntime.push(name);
  }
  assert.equal(changedRuntime.length, fixedRuntime.length, 'A required runtime fix is unchanged from installed baseline');
  const builtAt = (await fs.stat(path.join(root, 'dist/index.html'))).mtimeMs;
  for (const name of fixedSource) {
    assert((await fs.stat(path.join(root, name))).mtimeMs <= builtAt, 'Build predates source fix: ' + name);
    sourceHashes[name] = await hashFile(path.join(root, name));
  }
  const exe = 'Twin Stars Studio.exe';
  assert.equal(await hashFile(path.join(candidate, exe)), await hashFile(path.join(baseline, exe)), 'Electron executable differs from baseline');
  const report = {
    ok: true, version: metadata.version, localBuild: metadata.localBuild,
    asarSha256: await hashFile(archive), originalAsarSha256: await hashFile(original),
    sourceFilesVerified: counts, fixedRuntimeFilesVerified: changedRuntime.length,
    fixedFrontendSourcesVerified: fixedSource.length, dependencyFilesVerified: currentDependencies.length,
    unpackedFilesVerified: unpacked.length, executableUnchanged: true,
    unreferencedBaselineDistAssets: staleDistAssets.length,
    candidateReadOnly: true, baselineReadOnly: true, userProfileAccessed: false,
    durationMs: Math.round(performance.now() - started), completedAt: new Date().toISOString(),
  };
  await fs.writeFile(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
