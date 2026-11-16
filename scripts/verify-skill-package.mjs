import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const builderRequire = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(process.argv[2] || 'release/skill-beta-final/win-unpacked');
const archive = path.join(root, 'resources', 'app.asar');
let checked = 0;
async function verifyTree(directory) {
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) await verifyTree(file);
    else {
      assert.equal(Buffer.compare(asar.extractFile(archive, file), await fs.readFile(file)), 0, `Stale packaged file: ${file}`);
      checked++;
    }
  }
}
await verifyTree('desktop');
await verifyTree('dist');
// Server modules run from the installed archive, not the Vite bundle.
// Verify the new shared capability module as well as all packaged adapters.
const serverFiles = asar.listPackage(archive).map(file => file.replace(/\\/g, '/').replace(/^\//, '')).filter(file => /^server\/.*\.(?:mjs|cjs)$/.test(file));
assert(serverFiles.includes('server/modelCapabilities.mjs'), 'Missing packaged model capabilities');
assert(serverFiles.includes('server/materialRole.mjs'), 'Missing packaged material classification shared by desktop intake');
assert(serverFiles.includes('server/limitedBody.cjs'), 'Missing packaged bounded response reader');
const archiveFiles = asar.listPackage(archive).map(file => file.replace(/\\/g, '/'));
assert(!archiveFiles.some(file => /\/onnxruntime-node\/bin\/napi-v6\/(linux|darwin|win32\/arm64)\//.test(file)), 'Non-Windows-x64 ONNX binaries inflate the installer');
assert(archiveFiles.some(file => /\/onnxruntime-node\/bin\/napi-v6\/win32\/x64\/onnxruntime\.dll$/.test(file)), 'Windows x64 ONNX runtime missing');
for (const file of serverFiles) {
  assert.equal(Buffer.compare(asar.extractFile(archive, file), await fs.readFile(file)), 0, `Stale packaged server file: ${file}`);
  checked++;
}
const manifest = JSON.parse(await fs.readFile('resources/skills-manifest.json', 'utf8'));
const installed = JSON.parse(await fs.readFile(path.join(root, 'resources', 'studio-resources', 'skills-manifest.json'), 'utf8'));
assert.deepEqual(installed, manifest);
// Software adapters are outside the pinned skill manifest, but must still be
// present and byte-identical to the reviewed release source.
for (const name of ['compile_prompt_v1.py', 'max_control_v1.py']) {
  const relative = path.join('adapters', name);
  assert.equal(Buffer.compare(await fs.readFile(path.join('resources', relative)), await fs.readFile(path.join(root, 'resources', 'studio-resources', relative))), 0, `Stale or missing software adapter: ${name}`);
  checked++;
}
const metadata = JSON.parse(asar.extractFile(archive, 'package.json').toString());
assert.equal(metadata.version, process.argv[3] || '0.1.28-beta.1');
const result = { ok: true, root, checkedFiles: checked, skillVersion: manifest.version, appVersion: metadata.version };
await fs.mkdir('build-cache', { recursive: true });
await fs.writeFile('build-cache/skill-package-report.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
