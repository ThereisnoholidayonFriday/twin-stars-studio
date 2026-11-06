import { it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';

it('extracts real folder content and full-size pixels with scope and version checks', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-extract-'));
  const folders = createFolderReader(root);
  try {
    const input = path.join(root, 'input'); await fs.mkdir(path.join(input, 'nested'), { recursive: true });
    const original = '正文'.repeat(15000) + ' END-OF-FILE';
    await fs.writeFile(path.join(input, 'nested', '要求.txt'), original);
    await sharp({ create: { width: 3000, height: 1500, channels: 4, background: '#123456aa' } }).png().toFile(path.join(input, 'product.png'));
    const linked = await folders.grant(input, 'project');
    const service = createMaterialService(root, folders);
    const manifest = await service.prepare(linked.id);
    const read = row => service.extract({ folderId: linked.id, projectId: 'project', fileId: row.id, version: row.version });
    const document = manifest.files.find(row => row.relativePath.endsWith('.txt'));
    const result = await read(document);
    expect(result.content).toBe(original);
    expect(Buffer.from(result.sourceData, 'base64').toString()).toBe(original);
    const image = await read(manifest.files.find(row => row.relativePath === 'product.png'));
    expect(image.images[0]).toMatchObject({ width: 3000, height: 1500 });
    const metadata = await sharp(Buffer.from(image.images[0].source.split(',')[1], 'base64')).metadata();
    expect(metadata.hasAlpha).toBe(true);
    await expect(service.extract({ folderId: linked.id, projectId: 'other-project', fileId: document.id, version: document.version })).rejects.toThrow('尚未关联');
    await expect(read({ ...document, version: 'stale' })).rejects.toThrow('资料版本');
    await fs.writeFile(path.join(input, 'nested', '要求.txt'), 'changed');
    await expect(read(document)).rejects.toThrow('原文件已变化');
    const fresh = await service.prepare(linked.id);
    expect((await read(fresh.files.find(row => row.relativePath.endsWith('.txt')))).content).toBe('changed');
  } finally { await folders.close(); await fs.rm(root, { recursive: true, force: true }); }
});
