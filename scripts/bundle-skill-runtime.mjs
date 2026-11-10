import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve('resources');
const pythonSource = process.argv[2];
if (pythonSource) {
  const destination = path.join(root, 'runtime', 'python');
  await fs.mkdir(destination, { recursive: true });
  for (const name of ['python.exe', 'python3.dll', 'python312.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'LICENSE.txt', 'DLLs', 'Lib']) {
    await fs.cp(path.join(pythonSource, name), path.join(destination, name), {
      recursive: true, filter: source => !source.split(path.sep).some(p => ['site-packages', '__pycache__', 'test', 'tests', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip'].includes(p)),
    });
  }
  for (const name of ['PIL', 'pillow.libs']) {
    const source = path.join(pythonSource, 'Lib', 'site-packages', name);
    if (await fs.stat(source).catch(() => null)) await fs.cp(source, path.join(destination, 'Lib', 'site-packages', name), { recursive: true });
  }
}
const files = {};
async function walk(dir) {
  for (const item of await fs.readdir(dir, { withFileTypes: true })) {
    if (item.name === '__pycache__' || item.name.endsWith('.pyc')) continue;
    const file = path.join(dir, item.name);
    if (item.isDirectory()) await walk(file);
    else files[path.relative(root, file).replaceAll('\\', '/')] = crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  }
}
await walk(path.join(root, 'skills'));
await walk(path.join(root, 'adapters'));
await fs.writeFile(path.join(root, 'skills-manifest.json'), JSON.stringify({
  id: 'twin-stars-agent-max', version: '6.0-commercial-v1-studio.3', adapterVersion: 1, selectionAdapterVersion: 2,
  source: 'User supplied Twin Stars Agent Max', files,
}, null, 2));
console.log(`Bundled ${Object.keys(files).length} skill resources.`);
