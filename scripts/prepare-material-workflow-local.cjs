// Build a local, reviewable candidate. This never writes to the installed app/profile.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const builder = createRequire(require.resolve('electron-builder'));
const asar = createRequire(builder.resolve('app-builder-lib'))('@electron/asar');
const root = path.resolve(__dirname, '..');
const buildRoot = root;
const installed = 'E:/Twin Stars studio';
const original = path.join(installed, 'resources/app.asar');
const prepared = path.join(root, 'build-cache/material-workflow-simplify-20261109');
const source = path.join(prepared, 'app-source');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const originalAsarSha256 = digest(await fs.readFile(original));
  if (originalAsarSha256 !== '67c2839192e4863115ffb04dfac3d99b93d6bd928d6bcabb8c69527c3c9ad256') throw Error('Installed baseline changed; inspect it before preparing another patch.');
  const metadata = JSON.parse(asar.extractFile(original, 'package.json'));
  if (metadata.version !== '0.1.58') throw Error('Unexpected installed baseline');
  const current = JSON.parse(await fs.readFile(path.join(root, 'package.json')));
  for (const [name, version] of Object.entries(current.dependencies)) if (metadata.dependencies[name] !== version) throw Error('Dependency changed; a full package is required: ' + name);
  await fs.access(path.join(buildRoot, 'dist/index.html'));
  const resume = process.argv.includes('--resume-incomplete');
  if (resume) {
    if (await fs.access(path.join(prepared, 'source.json')).then(() => true, () => false)) throw Error('Cannot replace a reviewed candidate');
    await fs.access(path.join(source, 'package.json'));
  } else {
    await fs.mkdir(prepared); // Refuse to overwrite a previously reviewed candidate.
    asar.extractAll(original, source);
  }
  const sourceHashes = {};
  async function overlay(relative) {
    const base = path.join(buildRoot, relative);
    for (const entry of await fs.readdir(base, { withFileTypes: true })) {
      const rel = relative + '/' + entry.name;
      if (entry.isDirectory()) await overlay(rel);
      else {
        const bytes = await fs.readFile(path.join(buildRoot, rel));
        sourceHashes[rel] = digest(bytes);
        await fs.mkdir(path.dirname(path.join(source, rel)), { recursive: true });
        await fs.writeFile(path.join(source, rel), bytes);
      }
    }
  }
  for (const relative of ['dist', 'desktop', 'server']) await overlay(relative);
  metadata.localBuild = 'material-workflow-simplify-20261109-0.1.58';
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
  scan(asar.getRawHeader(original).header);
  const archive = path.join(prepared, 'app.asar');
  await asar.createPackageWithOptions(source, archive, { unpackDir: '{' + [...modules].join(',') + '}' });
  let verified = 0;
  async function verify(dir, relative = '') {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name), rel = path.join(relative, entry.name);
      if (entry.isDirectory()) await verify(file, rel);
      else {
        if (digest(await fs.readFile(file)) !== digest(await fs.readFile(original + '.unpacked/' + rel))) throw Error('Native dependency mismatch: ' + rel);
        verified++;
      }
    }
  }
  await verify(archive + '.unpacked');
  for (const [rel, hash] of Object.entries(sourceHashes)) if (digest(asar.extractFile(archive, path.normalize(rel))) !== hash) throw Error('Archive content mismatch: ' + rel);
  const candidate = path.join(prepared, 'candidate');
  await fs.cp(installed, candidate, { recursive: true });
  await fs.copyFile(archive, path.join(candidate, 'resources/app.asar'));
  const result = { originalAsarSha256, installedVersion: metadata.version, localBuild: metadata.localBuild, source: buildRoot, unpackedFilesVerified: verified, asarSha256: digest(await fs.readFile(archive)), sourceHashes, createdAt: new Date().toISOString() };
  await fs.writeFile(path.join(prepared, 'source.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ prepared, localBuild: result.localBuild, asarSha256: result.asarSha256, unpackedFilesVerified: verified }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
