import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { buildMaterialCache, fragmentMetadata } from '../desktop/material-cache.cjs';
import { hash } from '../desktop/service-storage.cjs';

const fixtures = [];
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'material-cache-recovery-'));
  const input = path.join(root, 'input'); await fs.mkdir(input);
  const folders = createFolderReader(root), linked = await folders.grant(input, 'p');
  const result = { root, input, folders, linked, service: createMaterialService(root, folders), directory: path.join(root, 'material-tasks', linked.id) };
  fixtures.push(result); return result;
}
afterEach(async () => { for (const item of fixtures.splice(0)) { await item.folders.close(); await fs.rm(item.root, { recursive: true, force: true }); } });

it.each(['missing', 'json', 'shape', 'modified-text'])('repairs a %s parsed cache while keeping every parent key and successful note byte-for-byte', async damage => {
  const h = await fixture();
  const original = 'HEAD-FACT\n' + 'x'.repeat(25000) + '\nTAIL-FACT';
  await fs.writeFile(path.join(h.input, 'brief.txt'), original);
  const first = await h.service.analyze(h.linked.id, 'model', item => ({ observer: { role: 'text_reading', model: 'reader' }, observation: item.locator }));
  const file = (await h.service.status(h.linked.id)).files[0], cachePath = path.join(h.directory, file.version + '.json');
  const notePath = path.join(h.directory, 'notes-' + hash('model') + '.json'), notes = await fs.readFile(notePath, 'utf8');
  if (damage === 'missing') await fs.rm(cachePath);
  if (damage === 'json') await fs.writeFile(cachePath, '{"fragments":');
  if (damage === 'shape') await fs.writeFile(cachePath, JSON.stringify({ fragments: [], warnings: [] }));
  if (damage === 'modified-text') { const cache = JSON.parse(await fs.readFile(cachePath, 'utf8')); cache.fragments[0].text = 'y' + cache.fragments[0].text.slice(1); await fs.writeFile(cachePath, JSON.stringify(cache)); }
  const restored = createMaterialService(h.root, h.folders);
  const result = await restored.analyze(h.linked.id, 'model', () => { throw new Error('Completed notes must not be called again'); });
  expect(result.complete).toBe(true);
  expect(result.notes).toEqual(first.notes);
  expect(await fs.readFile(notePath, 'utf8')).toBe(notes);
  expect((await restored.status(h.linked.id)).files[0]).toMatchObject({ version: file.version, sha256: file.sha256, status: 'parsed', fragments: 3 });
  const extracted = await restored.extract({ folderId: h.linked.id, projectId: 'p', fileId: file.id, version: file.version });
  expect(extracted.content).toBe(original);
  expect(extracted.textFragments.map(row => row.text).join('')).toBe(original);
  expect(extracted.textFragments[2]).toMatchObject({ sourceId: `${file.id}:2`, fileSha256: hash(original), relativePath: 'brief.txt', sourceStart: 24000, sourceEnd: original.length });
});

it.each(['missing', 'broken'])('rebuilds a %s manifest without changing the notes key or original source metadata', async damage => {
  const h = await fixture(); await fs.writeFile(path.join(h.input, 'brief.txt'), '真实文字');
  const original = await h.service.analyze(h.linked.id, 'model', item => item.text);
  const notePath = path.join(h.directory, 'notes-' + hash('model') + '.json'), before = await fs.readFile(notePath, 'utf8');
  const manifest = path.join(h.directory, 'manifest.json');
  if (damage === 'missing') await fs.rm(manifest); else await fs.writeFile(manifest, 'broken');
  const restored = createMaterialService(h.root, h.folders);
  const result = await restored.analyze(h.linked.id, 'model', () => { throw new Error('Do not repeat completed calls'); });
  expect(result.notes).toEqual(original.notes); expect(result.complete).toBe(true);
  expect(await fs.readFile(notePath, 'utf8')).toBe(before);
});

it('repairs missing raw text and image caches directly through fragment and scoped extraction', async () => {
  const h = await fixture();
  const png = await sharp({ create: { width: 33, height: 20, channels: 4, background: '#235a8caa' } }).png().toBuffer();
  await fs.writeFile(path.join(h.input, 'photo.png'), png);
  await fs.writeFile(path.join(h.input, 'brief.txt'), '第一行\n第二行');
  const manifest = await h.service.prepare(h.linked.id);
  const image = manifest.files.find(row => row.relativePath === 'photo.png'), text = manifest.files.find(row => row.relativePath === 'brief.txt');
  const before = await h.service.fragment(h.linked.id, image.id, 0);
  await fs.rm(path.join(h.directory, image.version + '.json'));
  expect(await h.service.fragment(h.linked.id, image.id, 0)).toEqual(before);
  await fs.writeFile(path.join(h.directory, text.version + '.json'), '{}');
  const result = await h.service.extract({ folderId: h.linked.id, projectId: 'p', fileId: text.id, version: text.version });
  expect(result.content).toBe('第一行\n第二行'); expect(result.locations).toHaveLength(2);
  expect(result.textFragments[0].locations.map(location => location.label)).toEqual(['第 1 行', '第 2 行']);
  await fs.rm(path.join(h.directory, image.version + '.json'));
  const extracted = await h.service.extract({ folderId: h.linked.id, projectId: 'p', fileId: image.id, version: image.version });
  expect(extracted.images[0]).toMatchObject({ width: 33, height: 20, sourceId: before.sourceId, locator: before.locator, fileSha256: hash(png), relativePath: 'photo.png' });
  expect(await sharp(Buffer.from(extracted.images[0].source.split(',')[1], 'base64')).raw().toBuffer()).toEqual(await sharp(png).raw().toBuffer());
});

it('does not bind old notes to changed parser boundaries, even after another retry', async () => {
  const h = await fixture(); await fs.writeFile(path.join(h.input, 'brief.txt'), 'original');
  await h.service.analyze(h.linked.id, 'model', item => item.text);
  const manifestPath = path.join(h.directory, 'manifest.json'), manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const file = manifest.files[0], notePath = path.join(h.directory, 'notes-' + hash('model') + '.json'), before = await fs.readFile(notePath, 'utf8');
  // Represents a surviving manifest from an older parser with a different body.
  file.characters++; await fs.writeFile(manifestPath, JSON.stringify(manifest)); await fs.rm(path.join(h.directory, file.version + '.json'));
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await h.service.analyze(h.linked.id, 'model', () => { throw new Error('Must not reassign previous notes'); });
    expect(result.complete).toBe(false); expect(result.notes).toEqual([]);
    expect(result.coverage[0]).toMatchObject({ coverageStatus: 'parse_failed', readError: true, analyzed: 0 });
    expect(result.coverage[0].warnings.join()).toContain('原片段内容不一致');
  }
  expect(await fs.readFile(notePath, 'utf8')).toBe(before);
});

it('rejects empty model observations, retains later successes, and retries only the missing parent', async () => {
  const h = await fixture(); await fs.writeFile(path.join(h.input, 'brief.txt'), 'x'.repeat(12001));
  let calls = 0;
  const first = await h.service.analyze(h.linked.id, 'model', item => ++calls === 1 ? { observer: { role: 'text_reading' }, observation: ' ' } : item.text);
  expect(first.coverage[0]).toMatchObject({ coverageStatus: 'analysis_failed', analyzed: 1, total: 2, readError: true });
  const retried = [];
  const second = await h.service.analyze(h.linked.id, 'model', item => { retried.push(item.sourceId); return item.text; });
  expect(second.complete).toBe(true); expect(retried).toEqual([second.notes[0].sourceId]);
});

it('preserves multiple real location records and image metadata without inventing page numbers', () => {
  const content = 'A'.repeat(12000) + 'B';
  const file = { id: 'file', version: 'version', sha256: hash(content), relativePath: 'book.xlsx' };
  const locations = [{ offset: 0, end: 12001, label: '工作表 产品 · A1' }, { offset: 12000, end: 12001, label: '工作表 报价 · B8' }];
  const image = { name: 'book.xlsx / xl/media/image1.png（产品 · A1；报价 · B8）', location: '产品 · A1；报价 · B8', source: 'data:image/png;base64,AA==', width: 10, height: 20 };
  const cache = buildMaterialCache({ content, locations, images: [image], warnings: [] }, file);
  expect(cache.fragments[1].locations).toEqual(locations);
  expect(cache.fragments[2].image).toEqual(image);
  expect(fragmentMetadata('folder', file, 2, cache.fragments[2])).toMatchObject({ sourceId: 'file:2', fileSha256: file.sha256, locator: image.name, imageIndex: 0 });
  expect(fragmentMetadata('folder', file, 1, cache.fragments[1])).not.toHaveProperty('page');
});
it('stops additional paid observations when a completed result cannot be persisted', async () => {
  const h = await fixture(); await fs.writeFile(path.join(h.input, 'brief.txt'), 'x'.repeat(12001));
  const notePath = path.join(h.directory, 'notes-' + hash('model') + '.json');
  let calls = 0;
  const failed = await h.service.analyze(h.linked.id, 'model', async item => { calls++; await fs.mkdir(notePath); return item.text; });
  expect(calls).toBe(1);
  expect(failed.analysisStopped).toMatchObject({ category: 'storage', code: 'CACHE_WRITE_FAILED' });
  expect(failed.coverage[0]).toMatchObject({ analyzed: 0, failedFragments: [{ index: 1 }, { index: 2, deferred: true }] });
  await fs.rmdir(notePath);
  const resumed = await h.service.analyze(h.linked.id, 'model', item => item.text);
  expect(resumed.complete).toBe(true);
});
