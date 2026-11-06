import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { parseMaterial } from '../desktop/local-materials.cjs';
const roots = [];
async function fixture() { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-material-v2-')); roots.push(root); const input = path.join(root, 'input'); await fs.mkdir(input); const folder = createFolderReader(root); const linked = await folder.grant(input); return { root, input, linked, service: createMaterialService(root, folder) }; }
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }); });
it('reads the final part of long files, preserves unsupported coverage, and invalidates changed caches', async () => {
  const { input, linked, service } = await fixture();
  await fs.writeFile(path.join(input, 'long.txt'), 'a'.repeat(60000) + '\nTAIL-FACT-830');
  await fs.writeFile(path.join(input, 'unknown.bin'), Buffer.from([0, 255, 0]));
  const calls = [];
  const analyze = async f => { calls.push(f); return f.text; };
  const progress = [];
  const first = await service.analyze(linked.id, 'reader', analyze, undefined, (_label, value) => progress.push(value));
  expect(progress[0]).toMatchObject({ completed: 0, total: 6, file: 'long.txt', cached: false });
  expect(progress.at(-1)).toMatchObject({ completed: 6, total: 6, completedFiles: 1 });
  expect(first.notes.at(-1).note).toContain('TAIL-FACT-830');
  expect(first.complete).toBe(false);
  expect(first.coverage.find(f => f.file === 'unknown.bin').warnings).toContain('暂不支持此格式');
  const count = calls.length; await service.analyze(linked.id, 'reader', analyze); expect(calls.length).toBe(count);
  await fs.writeFile(path.join(input, 'long.txt'), 'CHANGED-FACT');
  const changed = await service.analyze(linked.id, 'reader', analyze);
  expect(changed.notes[0].note).toBe('CHANGED-FACT'); expect(calls.length).toBe(count + 1);
  const stat=await fs.stat(path.join(input,'long.txt'));
  await fs.writeFile(path.join(input,'long.txt'),'UPDATED-FACT');
  await fs.utimes(path.join(input,'long.txt'),stat.atime,stat.mtime);
  const sameMetadata=await service.analyze(linked.id,'reader',analyze);
  expect(sameMetadata.notes[0].note).toBe('UPDATED-FACT');
});
it('retains all Office embedded images beyond one hundred', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#eee' } }).png().toBuffer();
  const entries = { 'word/document.xml': strToU8('<w:document><w:t>资料</w:t></w:document>') };
  for (let i = 0; i < 103; i++) entries[`word/media/img${i}.png`] = png;
  const parsed = await parseMaterial(Buffer.from(zipSync(entries)), 'many.docx');
  expect(parsed.images).toHaveLength(103); expect(parsed.warnings.some(w => w.includes('100'))).toBe(false);
});
it('reads XMind JSON and reports unsupported archive entries without executing them', async () => {
  const xmind = zipSync({ 'content.json': strToU8(JSON.stringify([{ title: '产品需求', rootTopic: { title: '型号 AX-88' } }])) });
  expect((await parseMaterial(Buffer.from(xmind), 'brief.xmind')).content).toContain('AX-88');
  const zip = zipSync({ 'brief.txt': strToU8('真实文案'), 'run.exe': new Uint8Array([0, 0]) });
  const result = await parseMaterial(Buffer.from(zip), '资料.zip');
  expect(result.content).toContain('资料.zip!/brief.txt'); expect(result.warnings.join()).toContain('run.exe');
  const traversal = zipSync({ '../escape.txt': strToU8('bad') });
  await expect(parseMaterial(Buffer.from(traversal), 'bad.zip')).rejects.toThrow('越界');
});
it('stops between fragments and resumes completed observations without repeating calls', async () => {
  const { input, linked, service } = await fixture(); await fs.writeFile(path.join(input, 'long.txt'), 'x'.repeat(25000));
  const abort = new AbortController(); let count = 0;
  await expect(service.analyze(linked.id, 'reader', async f => { count++; abort.abort(); return f.text; }, abort.signal)).rejects.toThrow();
  expect(count).toBe(1);
  await service.analyze(linked.id, 'reader', async f => { count++; return f.text; }); expect(count).toBe(3);
});
