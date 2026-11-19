import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { createMaterialImages } from '../desktop/material-images.cjs';
import { assertMaterialMemory } from '../desktop/material-memory.cjs';
import { desktopHandler } from '../desktop/protocol.mjs';
const fixtures = [];
afterEach(async () => { vi.restoreAllMocks(); for (const h of fixtures.splice(0)) { await h.folders.close(); await fs.rm(h.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } });
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-material-memory-'));
  const input = path.join(root, 'input'); await fs.mkdir(input);
  const folders = createFolderReader(root), linked = await folders.grant(input, 'project');
  const h = { root, input, folders, linked, service: createMaterialService(root, folders), images: createMaterialImages(root) };
  fixtures.push(h); return h;
}
it('keeps original JPEG bytes on disk and returns a compact, reloadable image reference', async () => {
  const h = await fixture();
  const bytes = await sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#357ac1' } }).jpeg().toBuffer();
  await fs.writeFile(path.join(h.input, 'product.jpg'), bytes);
  const manifest = await h.service.prepare(h.linked.id), file = manifest.files[0];
  const args = { projectId: 'project', folderId: h.linked.id, fileId: file.id, version: file.version, imageDelivery: 'local', includeSource: false };
  const extracted = await h.service.extract(args);
  expect(extracted.sourceData).toBe('');
  expect(extracted.images[0]).toMatchObject({ width: 3200, height: 1800 });
  expect(extracted.images[0].source).toMatch(/^twin-stars:\/\/studio\/material-images\/[a-f0-9]{64}\.jpg$/);
  expect(JSON.stringify(extracted).length).toBeLessThan(12000);
  const reopened = createMaterialImages(h.root);
  const handler = desktopHandler(h.input, { materialImage: reopened.response });
  const response = await handler(new Request(extracted.images[0].source));
  expect(response.headers.get('content-type')).toBe('image/jpeg');
  expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  expect((await h.service.extract(args)).images[0].source).toBe(extracted.images[0].source);
  expect(await fs.readdir(path.join(h.root, 'material-images'))).toHaveLength(1);
  const head = await handler(new Request(extracted.images[0].source, { method: 'HEAD' }));
  expect(head.headers.get('content-length')).toBe(String(bytes.length)); expect(await head.text()).toBe('');
  await fs.rm(path.join(h.input, 'product.jpg'));
  expect((await reopened.response(new Request(extracted.images[0].source))).status).toBe(200);
  await expect(h.service.extract({ ...args, projectId: 'unlinked-project' })).rejects.toThrow('尚未关联');
}, 30000);
it('rejects cross-origin, traversal and non-image reads without exposing profile files', async () => {
  const h = await fixture();
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#fff8' } }).png().toBuffer();
  const source = await h.images.save(bytes, 'png');
  for (const request of [new Request(source, { headers: { origin: 'https://example.invalid' } }), new Request(source + '?file=secret'), new Request(source.replace(/[a-f0-9]{64}\.png$/, '%2e%2e%2fmodel-keys.enc'))]) expect((await h.images.response(request)).status).toBe(403);
  expect((await h.images.response(new Request(source, { method: 'POST' }))).status).toBe(405);
  expect((await h.images.response(new Request(source.replace(/[a-f0-9]{64}/, '0'.repeat(64))))).status).toBe(404);
});
it('pauses before allocating a file, leaves completed cache reusable, and resumes without rewriting it', async () => {
  const h = await fixture();
  await fs.writeFile(path.join(h.input, 'first.txt'), 'saved content');
  const first = await h.service.prepare(h.linked.id), file = first.files[0];
  const cachedPath = path.join(h.root, 'material-tasks', h.linked.id, file.version + '.json');
  const before = await fs.readFile(cachedPath);
  await fs.writeFile(path.join(h.input, 'second.txt'), 'new content');
  const memory = vi.spyOn(os, 'freemem').mockReturnValue(128 * 1024 * 1024);
  await expect(h.service.prepare(h.linked.id)).rejects.toMatchObject({ code: 'MATERIAL_MEMORY_PRESSURE' });
  expect(await h.service.status(h.linked.id)).toEqual(first); // Preflight cannot alter saved progress.
  memory.mockReturnValueOnce(16 * 1024 ** 3); // Pressure arrives after admission, before the next file.
  await expect(h.service.prepare(h.linked.id)).rejects.toMatchObject({ code: 'MATERIAL_MEMORY_PRESSURE' });
  const paused = await h.service.status(h.linked.id);
  expect(paused.status).toBe('paused'); expect(paused.files.find(row => row.id === file.id).status).toBe('parsed');
  await expect(h.service.extract({ projectId: 'project', folderId: h.linked.id, fileId: file.id, version: file.version })).rejects.toMatchObject({ code: 'MATERIAL_MEMORY_PRESSURE' });
  memory.mockReturnValue(16 * 1024 ** 3);
  expect((await h.service.prepare(h.linked.id)).status).toBe('ready');
  expect(await fs.readFile(cachedPath)).toEqual(before);
}, 30000);
it('accounts for source copies and decode size, not only free physical memory', () => {
  expect(() => assertMaterialMemory(100 * 1024 ** 2, 40_000_000, 700 * 1024 ** 2)).toThrow('内存');
  expect(() => assertMaterialMemory(100 * 1024 ** 2, 40_000_000, 4 * 1024 ** 3)).not.toThrow();
});
it('migrates legacy original bytes without reencoding and refuses non-local image requests', async () => {
  const h = await fixture();
  const bytes = await sharp({ create: { width: 5, height: 4, channels: 3, background: '#339966' } }).png().toBuffer();
  const source = await h.images.persist('data:image/png;base64,' + bytes.toString('base64'));
  expect(Buffer.from(await (await h.images.response(new Request(source))).arrayBuffer())).toEqual(bytes);
  expect(await h.images.persist('data:image/png;base64,' + bytes.toString('base64'))).toBe(source);
  await expect(h.images.persist('https://example.invalid/photo.png')).rejects.toThrow('本地');
  await expect(h.images.persist('data:image/png;base64,invalid!')).rejects.toThrow('编码');
});
