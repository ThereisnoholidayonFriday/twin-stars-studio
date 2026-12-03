// Read-only local candidate audit. No app/profile access, process launch, or install.
// node scripts/verify-scoped-local.cjs [--prepared build-cache/scoped-modules-local-20261109-r3]
//   [--baseline "E:/Twin Stars studio"] [--output build-cache/.../package-check.json]
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const expectedBuild = 'scoped-modules-20261109-r3-0.1.59';
const expectedBaseline = 'e03f62c439bb1c5592a77afd2bdbb278a2d8a341b4a555ccf738721f10f41203';
const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  assert(['--prepared', '--baseline', '--output'].includes(process.argv[i]), 'Unknown option: ' + process.argv[i]);
  assert(process.argv[i + 1], 'Missing option value: ' + process.argv[i]);
  options.set(process.argv[i], process.argv[i + 1]);
}
const requiredCanvasSources = [
  'src/components/Canvas.tsx', 'src/components/CanvasNodeCard.tsx',
  'src/components/CanvasComposer.tsx', 'src/components/CanvasNodeSidebar.tsx',
  'src/components/CanvasFields.tsx', 'src/components/CanvasThumbnail.tsx',
  'src/components/ImageResultCard.tsx', 'src/components/ImageResultCard.css',
  'src/components/useImageThumbnail.ts', 'src/imageThumbnail.ts',
  'src/canvasGraph.ts', 'src/canvasRendering.ts', 'src/canvasGeneration.ts',
  'src/canvasTextImport.ts', 'src/canvasModel.ts', 'src/canvasPorts.ts',
  'src/canvasOperations.ts', 'src/canvasSidebar.ts', 'src/canvasNodeUI.ts',
];
// Preserve the existing canvas and explicitly bind all four approved modules.
const requiredScopedSources = {
  coordinator: [
    'src/components/ProjectCoordinator.tsx', 'src/components/ProjectCoordinator.css',
    'src/components/ProjectMemoryDialog.tsx', 'src/components/ProjectMemoryDialog.css',
    'src/components/SkillRunPanel.tsx', 'src/components/RunDeliverables.tsx', 'src/components/RunDeliverables.css',
    'src/components/Workbench.tsx', 'desktop/skill-runner.cjs', 'desktop/studio-models.cjs',
    'desktop/evidence-package.cjs', 'desktop/source-control-context.cjs',
  ],
  assets: [
    'src/assetLibrary.ts', 'src/assetOrganization.ts', 'src/assetExports.ts',
    'src/assetFolderVersions.ts', 'src/assetFolderIntegration.ts',
    'src/components/AssetOrganization.tsx', 'src/components/AssetOrganization.css',
    'src/components/AssetFolderPicker.tsx', 'src/components/AssetFolderPicker.css',
    'src/components/AssetFolderVersionDetails.tsx',
    'src/components/AssetExportStatus.tsx', 'src/components/AssetExportStatus.css',
  ],
  materials: [
    'src/components/LibraryHub.tsx', 'src/components/LibraryHub.css',
    'src/components/ProjectMaterials.tsx', 'src/components/ProjectMaterials.css',
    'src/components/AssetCollectionDialog.tsx', 'src/components/AssetCollectionDialog.css',
    'src/components/PromptLibrary.tsx',
  ],
  productStandards: [
    'src/components/BrandLibrary.tsx', 'src/components/BrandLibrary.css',
    'src/components/BrandRuleSources.tsx', 'src/brandLibrary.ts',
    'src/brandSummary.ts', 'src/brandProvenance.ts',
  ],
  sharedIntegration: [
    'src/App.tsx', 'src/types.ts', 'src/utils.ts', 'src/projectMode.ts',
    'src/projectSharedPatch.ts', 'src/projectBundle.ts',
  ],
};
const requiredSources = [...new Set([...requiredCanvasSources, ...Object.values(requiredScopedSources).flat()])];
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const extractFile = (archive, name) => asar.extractFile(archive, path.normalize(name));
async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function inside(base, file) {
  const relative = path.relative(base, file);
  return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
function sourcePath(base, relative) {
  assert(typeof relative === 'string' && relative && !relative.includes('\\') && !relative.split('/').some(part => !part || part === '.' || part === '..'), 'Invalid manifest path');
  const target = path.resolve(base, relative);
  assert(inside(base, target), 'Manifest path escapes source: ' + relative);
  return target;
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
  const started = performance.now();
  const prepared = await fs.realpath(path.resolve(root, options.get('--prepared') || 'build-cache/scoped-modules-local-20261109-r3'));
  assert(inside(path.join(root, 'build-cache'), prepared), 'Prepared files must be inside build-cache');
  const candidate = await fs.realpath(path.join(prepared, 'candidate'));
  const baseline = await fs.realpath(path.resolve(root, options.get('--baseline') || 'E:/Twin Stars studio'));
  assert(inside(prepared, candidate) && candidate.toLowerCase() !== baseline.toLowerCase(), 'Candidate must be an isolated prepared directory');
  const output = path.resolve(root, options.get('--output') || path.join(prepared, 'package-check.json'));
  assert(inside(path.join(root, 'build-cache'), output), 'Report must be inside build-cache');
  assert(!inside(candidate, output) && !inside(baseline, output), 'Report must not modify candidate or baseline');
  await fs.mkdir(path.dirname(output), { recursive: true });
  assert(inside(path.join(root, 'build-cache'), await fs.realpath(path.dirname(output))), 'Report parent redirects outside build-cache');

  const manifest = await readJson(path.join(prepared, 'source.json'));
  const frozen = await readJson(path.join(prepared, 'freeze.json'));
  const freezeManifestSha256 = await hashFile(path.join(prepared, 'freeze.json'));
  const source = await fs.realpath(manifest.source);
  assert(inside(prepared, source) && !inside(candidate, source), 'Build source must be an isolated snapshot');
  assert.equal(await fs.realpath(frozen.buildSource), source, 'Source manifest points to a different freeze');
  assert.equal(manifest.localBuild, expectedBuild);
  assert.equal(frozen.localBuild, expectedBuild);
  assert.equal(manifest.installedVersion, '0.1.59');
  assert.equal(frozen.installedVersion, '0.1.59');
  assert.equal(manifest.originalAsarSha256, expectedBaseline);
  assert.equal(frozen.originalAsarSha256, expectedBaseline);
  assert.equal(manifest.freezeManifestSha256, freezeManifestSha256, 'Package is not bound to this freeze');
  assert.equal(manifest.snapshotCreatedAt, frozen.frozenAt);
  assert.equal(await fs.realpath(manifest.baselinePath), baseline, 'Package used a different installed baseline');
  assert.deepEqual(manifest.snapshotHashes, frozen.snapshotHashes, 'Packaged snapshot differs from frozen source');
  assert(Object.keys(frozen.snapshotHashes || {}).length > requiredSources.length, 'Missing frozen source inventory');
  for (const [relative, hash] of Object.entries(frozen.snapshotHashes)) {
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.equal(await hashFile(sourcePath(source, relative)), hash, 'Frozen source changed: ' + relative);
  }
  for (const directory of ['src', 'public', 'desktop', 'server', 'tests', 'scripts', 'docs', '.github']) {
    const expected = Object.keys(frozen.snapshotHashes).filter(name => name.startsWith(directory + '/')).sort();
    if (expected.length) assert.deepEqual((await filesUnder(path.join(source, directory))).map(name => directory + '/' + name), expected, 'Frozen source file set changed in ' + directory);
  }
  const builtAt = (await fs.stat(path.join(source, 'dist/index.html'))).mtimeMs;
  for (const relative of requiredSources) {
    assert(frozen.snapshotHashes[relative], 'Required module or retained canvas source missing from freeze: ' + relative);
    assert((await fs.stat(sourcePath(source, relative))).mtimeMs <= builtAt, 'Build predates frozen module source: ' + relative);
    assert.equal(await hashFile(sourcePath(root, relative)), frozen.snapshotHashes[relative], 'Required module source changed after freeze: ' + relative);
  }
  const buildReport = await readJson(path.join(prepared, 'build-report.json'));
  const testReport = await readJson(path.join(prepared, 'test-report.json'));
  for (const [name, report] of [['build', buildReport], ['test', testReport]]) {
    assert.equal(report.freezeManifestSha256, freezeManifestSha256, name + ' does not match frozen source');
    assert.equal(report.ok, true, name + ' report is unsuccessful');
    assert.equal(report.exitCode, 0, name + ' failed');
    assert(Date.parse(report.startedAt) >= Date.parse(frozen.frozenAt), name + ' started before freeze');
    assert(Date.parse(report.completedAt) >= Date.parse(report.startedAt), name + ' completion timestamp invalid');
  }
  assert.equal(manifest.buildStartedAt, buildReport.startedAt);
  assert.equal(manifest.buildCompletedAt, buildReport.completedAt);
  assert.equal(await hashFile(path.join(prepared, 'test-results.json')), testReport.testResultsSha256, 'Test results differ from the passing report');
  const testResults = await readJson(path.join(prepared, 'test-results.json'));
  assert.equal(testResults.success, true);
  assert(testResults.numTotalTests > 0 && testResults.numPassedTests > 0, 'No snapshot tests ran');
  assert.equal(testResults.numFailedTests, 0);
  assert.equal(testResults.numTotalTests, testReport.total);
  assert.equal(testResults.numPassedTests, testReport.passed);
  assert(Date.parse(manifest.createdAt) >= Date.parse(buildReport.completedAt), 'Package predates build');

  const archive = path.join(candidate, 'resources/app.asar');
  const original = path.join(baseline, 'resources/app.asar');
  const asarSha256 = await hashFile(archive), originalAsarSha256 = await hashFile(original);
  assert.equal(originalAsarSha256, expectedBaseline, 'Installed baseline changed');
  assert.equal(asarSha256, manifest.asarSha256, 'Candidate does not match packaging manifest');
  assert.equal(await hashFile(path.join(prepared, 'app.asar')), asarSha256, 'Staged archive and candidate differ');
  const metadata = JSON.parse(extractFile(archive, 'package.json'));
  const baselineMetadata = JSON.parse(extractFile(original, 'package.json'));
  const sourceMetadata = await readJson(path.join(source, 'package.json'));
  assert.equal(metadata.version, '0.1.59');
  assert.equal(baselineMetadata.version, '0.1.59');
  assert.equal(sourceMetadata.version, '0.1.59');
  assert.equal(metadata.localBuild, expectedBuild);
  const candidateMetadataFields = { ...metadata }, baselineMetadataFields = { ...baselineMetadata };
  delete candidateMetadataFields.localBuild; delete baselineMetadataFields.localBuild;
  assert.deepEqual(candidateMetadataFields, baselineMetadataFields, 'Unexpected package metadata changes');
  assert.deepEqual(metadata.dependencies, baselineMetadata.dependencies, 'Runtime dependency declarations changed');
  assert.deepEqual(metadata.dependencies, sourceMetadata.dependencies, 'Frozen dependency declarations differ from package');

  const currentFiles = archiveFiles(archive), baselineFiles = archiveFiles(original);
  const dependencyNames = [...currentFiles.keys()].filter(name => name.startsWith('node_modules/')).sort();
  assert.deepEqual(dependencyNames, [...baselineFiles.keys()].filter(name => name.startsWith('node_modules/')).sort(), 'Runtime dependency file set changed');
  const dependencies = [], counts = { packed: 0, unpacked: 0, links: 0 };
  for (const name of dependencyNames) {
    const current = currentFiles.get(name), previous = baselineFiles.get(name);
    assert.equal(current.unpacked, previous.unpacked, 'Dependency unpacking changed: ' + name);
    assert.equal(current.link, previous.link, 'Dependency link changed: ' + name);
    assert.equal(current.size, previous.size, 'Dependency size changed: ' + name);
    if (current.link) { counts.links++; dependencies.push([name, 'link', current.link]); continue; }
    // Hash actual bytes, never accept the ASAR integrity header as proof of content.
    const before = previous.unpacked ? await hashFile(path.join(original + '.unpacked', name)) : digest(extractFile(original, name));
    const after = current.unpacked ? await hashFile(path.join(archive + '.unpacked', name)) : digest(extractFile(archive, name));
    assert.equal(after, before, 'Runtime dependency bytes changed: ' + name);
    if (current.integrity?.algorithm === 'SHA256') assert.equal(current.integrity.hash, after, 'ASAR integrity mismatch: ' + name);
    counts[current.unpacked ? 'unpacked' : 'packed']++;
    dependencies.push([name, after]);
  }
  const unpackedNames = [...currentFiles].filter(([, item]) => item.unpacked && !item.link).map(([name]) => name).sort();
  assert(unpackedNames.every(name => name.startsWith('node_modules/')), 'Unexpected unpacked application source');
  assert.deepEqual(await filesUnder(archive + '.unpacked'), unpackedNames, 'Candidate unpacked file set differs from archive');
  assert.deepEqual(await filesUnder(original + '.unpacked'), unpackedNames, 'Baseline unpacked file set differs from archive');
  assert.equal(manifest.unpackedFilesVerified, counts.unpacked, 'Packager unpacked verification count differs');

  const sourceHashes = {}, sourceCounts = {};
  for (const directory of ['desktop', 'server', 'dist']) {
    const names = await filesUnder(path.join(source, directory));
    sourceCounts[directory] = names.length;
    for (const name of names) {
      const relative = directory + '/' + name;
      const hash = await hashFile(sourcePath(source, relative));
      assert.equal(manifest.sourceHashes[relative], hash, 'Packaging manifest source differs: ' + relative);
      assert(currentFiles.has(relative), 'Missing package source: ' + relative);
      assert.equal(digest(extractFile(archive, relative)), hash, 'Packaged source differs from freeze/build: ' + relative);
      sourceHashes[relative] = hash;
    }
    const expected = new Set(names.map(name => directory + '/' + name));
    assert.deepEqual([...currentFiles.keys()].filter(name => name.startsWith(directory + '/') && !expected.has(name)), [], 'Unexpected extra application source in ' + directory);
  }
  assert.deepEqual(Object.keys(manifest.sourceHashes).sort(), Object.keys(sourceHashes).sort(), 'Packaging source inventory differs from frozen build');
  const exe = 'Twin Stars Studio.exe';
  const exeSha256 = await hashFile(path.join(candidate, exe));
  assert.equal(exeSha256, await hashFile(path.join(baseline, exe)), 'Executable changed');
  const report = {
    ok: true, version: metadata.version, localBuild: metadata.localBuild, asarSha256, originalAsarSha256,
    freezeManifestSha256, frozenSourceFilesVerified: Object.keys(frozen.snapshotHashes).length,
    snapshotTestsPassed: testResults.numPassedTests, testResultsSha256: testReport.testResultsSha256,
    requiredCanvasSourcesVerified: requiredCanvasSources.length,
    requiredScopedSourcesVerified: Object.fromEntries(Object.entries(requiredScopedSources).map(([module, files]) => [module, files.length])),
    requiredSourceFilesVerified: requiredSources.length, sourceFilesVerified: sourceCounts,
    dependencyFilesVerified: dependencyNames.length, packedFilesVerified: counts.packed,
    unpackedFilesVerified: counts.unpacked, dependencyLinksVerified: counts.links,
    dependencyManifestSha256: digest(JSON.stringify(dependencies)), exeSha256, executableUnchanged: true,
    unreferencedBaselineDistAssets: 0,
    candidateReadOnly: true, baselineReadOnly: true, userProfileAccessed: false,
    durationMs: Math.round(performance.now() - started), completedAt: new Date().toISOString(),
  };
  await fs.writeFile(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
