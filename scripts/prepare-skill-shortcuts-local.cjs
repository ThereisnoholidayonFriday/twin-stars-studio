const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const installed = 'E:/Twin Stars studio';
const archive = path.join(installed, 'resources/app.asar');
const hubPatch = process.argv.includes('--coordinator-hub');
const quotaPatch = hubPatch || process.argv.includes('--quota-error');
const promptPatch = quotaPatch || process.argv.includes('--prompt-lifecycle');
const questionsPatch = promptPatch || process.argv.includes('--questions');
const coordinatorPatch = questionsPatch || process.argv.includes('--coordinator');
const prepared = path.join(root, hubPatch ? 'build-cache/coordinator-hub-0.1.54-final' : quotaPatch ? 'build-cache/quota-error-0.1.54' : promptPatch ? 'build-cache/prompt-lifecycle-0.1.54' : questionsPatch ? 'build-cache/coordinator-questions-0.1.54' : coordinatorPatch ? 'build-cache/project-coordinator-0.1.54' : 'build-cache/skill-shortcuts-0.1.54');
const baseline = hubPatch ? 'build-cache/quota-error-0.1.54/app-source' : quotaPatch ? 'build-cache/prompt-lifecycle-0.1.54/app-source' : promptPatch ? 'build-cache/coordinator-questions-0.1.54/app-source' : questionsPatch ? 'build-cache/project-coordinator-0.1.54/app-source' : 'build-cache/skill-shortcuts-0.1.54/app-source';
const source = path.join(prepared, 'app-source');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const originalAsarSha256 = digest(await fs.readFile(archive));
  const metadata = JSON.parse(asar.extractFile(archive, 'package.json'));
  if (metadata.version !== '0.1.54') throw Error('Installed version changed');
  const originalService = asar.extractFile(archive, 'desktop/studio-services.cjs').toString().replace(/\r\n/g, '\n');
  if (coordinatorPatch && metadata.localBuild !== (hubPatch ? 'quota-error-20261105-0.1.54' : quotaPatch ? 'prompt-lifecycle-20261105-0.1.54' : promptPatch ? 'coordinator-questions-20261105-0.1.54' : questionsPatch ? 'project-coordinator-20261105-0.1.54' : 'skill-shortcuts-20261105-0.1.54')) throw Error('Installed baseline changed; review the new version first');
  const committedService = (coordinatorPatch ? await fs.readFile(path.join(root, baseline, 'desktop/studio-services.cjs'), 'utf8') : execFileSync('git', ['show', 'HEAD:desktop/studio-services.cjs'], { cwd: root, encoding: 'utf8' })).replace(/\r\n/g, '\n');
  if (originalService !== committedService) throw Error('Installed service differs from release source');
  await fs.mkdir(prepared, { recursive: true });
  try { await fs.access(source); throw Error('Preparation already exists; use a fresh directory'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  asar.extractAll(archive, source);
  if (!quotaPatch || hubPatch) await fs.cp(path.join(root, 'dist'), path.join(source, 'dist'), { recursive: true });
  const patchFiles = hubPatch ? ['skill-runner.cjs', 'material-service.cjs', 'studio-models.cjs', 'preload.cjs'] : quotaPatch ? [] : coordinatorPatch ? ['studio-services.cjs', 'skill-runner.cjs', 'project-coordinator.cjs'] : ['studio-services.cjs'];
  if (coordinatorPatch && asar.extractFile(archive, 'desktop/skill-runner.cjs').toString().replace(/\r\n/g, '\n') !== (questionsPatch ? await fs.readFile(path.join(root, baseline, 'desktop/skill-runner.cjs'), 'utf8') : execFileSync('git', ['show', 'HEAD:desktop/skill-runner.cjs'], { cwd: root, encoding: 'utf8' })).replace(/\r\n/g, '\n')) throw Error('Installed runner differs from release source');
  for (const name of patchFiles) await fs.copyFile(path.join(root, 'desktop', name), path.join(source, 'desktop', name));
  if (promptPatch) {
    const file = quotaPatch ? 'server/modelServiceError.mjs' : 'server/modelBridge.mjs';
    if (asar.extractFile(archive, file).toString().replace(/\r\n/g, '\n') !== (await fs.readFile(path.join(root, baseline, file), 'utf8')).replace(/\r\n/g, '\n')) throw Error('Installed model bridge changed');
    await fs.copyFile(path.join(root, file), path.join(source, file));
  }
  metadata.localBuild = hubPatch ? 'coordinator-hub-20261105-0.1.54' : quotaPatch ? 'quota-error-20261105-0.1.54' : promptPatch ? 'prompt-lifecycle-20261105-0.1.54' : questionsPatch ? 'coordinator-questions-20261105-0.1.54' : coordinatorPatch ? 'project-coordinator-20261105-0.1.54' : 'skill-shortcuts-20261105-0.1.54';
  await fs.writeFile(path.join(source, 'package.json'), JSON.stringify(metadata, null, 2));
  const modules = new Set();
  function scan(node, name = '', unpacked = false) {
    unpacked ||= !!node.unpacked;
    if (node.files) for (const [key, child] of Object.entries(node.files)) scan(child, name ? name + '/' + key : key, unpacked);
    else if (unpacked) {
      const parts = name.split('/');
      if (parts[0] !== 'node_modules') throw Error('Unexpected unpacked application source');
      modules.add(parts.slice(0, parts[1].startsWith('@') ? 3 : 2).join('/'));
    }
  }
  scan(asar.getRawHeader(archive).header);
  const output = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(source, output, { unpackDir: '{' + [...modules].join(',') + '}' });
  let verified = 0;
  async function verify(dir, relative = '') {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name), rel = path.join(relative, entry.name);
      if (entry.isDirectory()) await verify(file, rel);
      else {
        if (digest(await fs.readFile(file)) !== digest(await fs.readFile(archive + '.unpacked/' + rel))) throw Error('Unpacked dependency mismatch: ' + rel);
        verified++;
      }
    }
  }
  await verify(output + '.unpacked');
  const candidate = path.join(prepared, 'candidate');
  await fs.cp(installed, candidate, { recursive: true });
  await fs.copyFile(output, path.join(candidate, 'resources/app.asar'));
  const result = { originalAsarSha256, installedVersion: metadata.version, localBuild: metadata.localBuild, source: root, unpackedFilesVerified: verified, asarSha256: digest(await fs.readFile(output)) };
  await fs.writeFile(path.join(prepared, 'source.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
