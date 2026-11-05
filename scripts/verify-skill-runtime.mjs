import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
const root = path.resolve('resources'), manifest = JSON.parse(await fs.readFile(path.join(root, 'skills-manifest.json'), 'utf8'));
for (const [name, expected] of Object.entries(manifest.files)) {
  const actual = crypto.createHash('sha256').update(await fs.readFile(path.join(root, name))).digest('hex');
  if (actual !== expected) throw new Error(`Skill resource changed; rebuild manifest deliberately: ${name}`);
}
for (const name of ['runtime/python/python.exe', 'runtime/python/Lib/site-packages/PIL/Image.py', 'runtime/libreoffice/program/soffice.exe', 'runtime/libreoffice/LICENSE.html', 'ocr/eng.traineddata.gz', 'ocr/chi_sim.traineddata.gz']) await fs.access(path.join(root, name));
console.log(`Verified ${manifest.version}: ${Object.keys(manifest.files).length} fixed resources, Python/Pillow, Office and OCR.`);
