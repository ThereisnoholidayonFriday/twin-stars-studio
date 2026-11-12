import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { parseMaterial } from '../desktop/local-materials.cjs';
import { hash } from '../desktop/service-storage.cjs';
const roots = [], folders = [], operations = new Set(), controllers = new Map();
function materialService(root, folder) {
  const service = createMaterialService(root, folder), analyze = service.analyze;
  service.analyze = (...args) => {
    args[3] ||= controllers.get(root).signal;
    const work = analyze(...args); operations.add(work);
    work.finally(() => operations.delete(work)).catch(() => {});
    return work;
  };
  return service;
}
async function fixture() { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-material-v2-')); roots.push(root); controllers.set(root, new AbortController()); const input = path.join(root, 'input'); await fs.mkdir(input); const folder = createFolderReader(root); folders.push(folder); const linked = await folder.grant(input); return { root, input, linked, folder, service: materialService(root, folder) }; }
afterEach(async () => {
  for (const controller of controllers.values()) controller.abort();
  await Promise.allSettled([...operations]);
  for (const folder of folders.splice(0)) await folder.close();
  for (const root of roots.splice(0)) {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('studio-material-v2-')) throw new Error('Unexpected cleanup path');
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  controllers.clear();
}, 30000);
// These are real disk/decoder integration tests; default unit-test budgets are too short on hosted Windows.
it('reads all 68 fragments in bounded pages with identical source bindings and rejects a changed version', async () => {
  const { root, input, linked, service, folder } = await fixture();
  await fs.writeFile(path.join(input, 'all-facts.txt'), 'x'.repeat(68 * 12000 - 9) + 'TAIL-FACT');
  const state = await service.prepare(linked.id), file = state.files[0];
  expect(file.fragments).toBe(68);
  const cache = path.join(root, 'material-tasks', linked.id, file.version + '.json');
  const spy = vi.spyOn(fs, 'readFile');
  try {
    const legacy = [];
    for (let i = 0; i < file.fragments; i++) legacy.push(await service.fragment(linked.id, file.id, i));
    expect(spy.mock.calls.filter(([name]) => name === cache)).toHaveLength(68);
    spy.mockClear();
    const paged = [];
    for (let start = 0; start < file.fragments; start += 16) {
      const page = await service.fragments(linked.id, file.id, start, 16, file.version);
      expect(page.length).toBeLessThanOrEqual(16); paged.push(...page);
    }
    expect(paged).toEqual(legacy);
    expect(spy.mock.calls.filter(([name]) => name === cache)).toHaveLength(5);
    expect(paged.map(row => row.text).join('')).toBe(await fs.readFile(path.join(input, 'all-facts.txt'), 'utf8'));
    await expect(service.fragments(linked.id, file.id, 0, 17)).rejects.toThrow('范围');
    await fs.writeFile(path.join(input, 'all-facts.txt'), 'changed source');
    await service.prepare(linked.id);
    await expect(service.fragments(linked.id, file.id, 0, 16, file.version)).rejects.toThrow('版本已变化');
  } finally { spy.mockRestore(); await folder.close(); }
}, 30000); // Includes the intentionally slow legacy path: 68 full-cache validations.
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
  const changedProgress = [];
  const changed = await service.analyze(linked.id, 'reader', analyze, undefined, (_label, value) => changedProgress.push(value));
  expect(changed.notes[0].note).toBe('CHANGED-FACT'); expect(calls.length).toBe(count + 1);
  expect(changedProgress[0]).toMatchObject({ completed: 0, total: 1, completedFiles: 0 });
  expect(changedProgress.at(-1)).toMatchObject({ completed: 1, total: 1, completedFiles: 1 });
  const stat=await fs.stat(path.join(input,'long.txt'));
  await fs.writeFile(path.join(input,'long.txt'),'UPDATED-FACT');
  await fs.utimes(path.join(input,'long.txt'),stat.atime,stat.mtime);
  const sameMetadata=await service.analyze(linked.id,'reader',analyze);
  expect(sameMetadata.notes[0].note).toBe('UPDATED-FACT');
}, 30000);
it('retains all Office embedded images beyond one hundred', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#eee' } }).png().toBuffer();
  const entries = { 'word/document.xml': strToU8('<w:document><w:t>资料</w:t></w:document>') };
  for (let i = 0; i < 103; i++) entries[`word/media/img${i}.png`] = png;
  const parsed = await parseMaterial(Buffer.from(zipSync(entries)), 'many.docx');
  expect(parsed.images).toHaveLength(103); expect(parsed.warnings.some(w => w.includes('100'))).toBe(false);
}, 30000);
it('reads XMind JSON and reports unsupported archive entries without executing them', async () => {
  const xmind = zipSync({ 'content.json': strToU8(JSON.stringify([{ title: '产品需求', rootTopic: { title: '型号 AX-88' } }])) });
  expect((await parseMaterial(Buffer.from(xmind), 'brief.xmind')).content).toContain('AX-88');
  const zip = zipSync({ 'brief.txt': strToU8('真实文案'), 'run.exe': new Uint8Array([0, 0]) });
  const result = await parseMaterial(Buffer.from(zip), '资料.zip');
  expect(result.content).toContain('资料.zip!/brief.txt'); expect(result.warnings.join()).toContain('run.exe');
  const traversal = zipSync({ '../escape.txt': strToU8('bad') });
  await expect(parseMaterial(Buffer.from(traversal), 'bad.zip')).rejects.toThrow('越界');
}, 30000);
it('stops between fragments and resumes completed observations without repeating calls', async () => {
  const { input, linked, service } = await fixture(); await fs.writeFile(path.join(input, 'long.txt'), 'x'.repeat(25000));
  const abort = new AbortController(); let count = 0;
  await expect(service.analyze(linked.id, 'reader', async f => { count++; abort.abort(); return f.text; }, abort.signal)).rejects.toThrow();
  expect(count).toBe(1);
  await service.analyze(linked.id, 'reader', async f => { count++; return f.text; }); expect(count).toBe(3);
}, 30000);
it('resumes failed and unattempted observations after a service failure without repeating completed calls', async () => {
  const { root, input, linked, folder, service } = await fixture();
  await fs.writeFile(path.join(input, 'training.txt'), 'x'.repeat(42 * 12000));
  let calls = 0;
  const first = await service.analyze(linked.id, 'reader', async fragment => {
    if (++calls === 41) throw Object.assign(new Error('HTTP 524 · 网关超时'), { httpStatus: 524, category: 'provider_timeout' });
    return fragment.locator;
  });
  expect(calls).toBe(41);
  expect(first.coverage[0]).toMatchObject({ total: 42, analyzed: 40, readError: true, failedFragments: [{ index: 41, locator: 'training.txt 字符 480001–492000', message: 'HTTP 524 · 网关超时' }, { index: 42, deferred: true }] });
  expect(first.notes).toHaveLength(40);
  const restored = materialService(root, folder);
  const retried = [];
  const result = await restored.analyze(linked.id, 'reader', async fragment => { retried.push(fragment.locator); return fragment.locator; });
  expect(retried).toEqual(['training.txt 字符 480001–492000', 'training.txt 字符 492001–504000']);
  expect(result.coverage[0]).toMatchObject({ analyzed: 42, total: 42, readError: false, failedFragments: [] });
  expect(result.complete).toBe(true);
  expect(result.notes).toHaveLength(42);
}, 30000);
it('restores all current cached progress before retrying missing first fragments and preserves later cached notes after a failure', async () => {
  const { root, input, linked, folder, service } = await fixture();
  for (let index = 0; index < 17; index++) await fs.writeFile(path.join(input, `${String(index).padStart(2, '0')}-complete.txt`), 'x'.repeat(index === 16 ? 12001 : 1));
  await fs.writeFile(path.join(input, '17-slides.txt'), 'x'.repeat(42 * 12000));
  await fs.writeFile(path.join(input, '18-sheet.txt'), 'x'.repeat(80 * 12000));
  await service.analyze(linked.id, 'reader', async item => item.locator);
  const state = await service.status(linked.id);
  const pending = state.files.filter(file => /^(17|18)-/.test(file.relativePath));
  const notePath = path.join(root, 'material-tasks', linked.id, 'notes-' + hash('reader') + '.json');
  const notes = JSON.parse(await fs.readFile(notePath, 'utf8'));
  for (const file of pending) delete notes[`${file.version}:0`];
  await fs.writeFile(notePath, JSON.stringify(notes));
  const restored = materialService(root, folder), calls = [], progress = [];
  const failed = await restored.analyze(linked.id, 'reader', async item => {
    calls.push(item.locator);
    throw Object.assign(new Error('网关超时'), { providerResult: { httpStatus: 524, errorCategory: 'provider_timeout' } });
  }, undefined, (label, value) => progress.push({ label, ...value }));
  expect(progress[0]).toMatchObject({ completed: 138, total: 140, completedFiles: 17, totalFiles: 19, cached: true });
  expect(progress.every(item => item.completed === 138 && item.completedFiles === 17)).toBe(true);
  expect(progress.find(item => item.file === '17-slides.txt' && item.fragment === 1).label).toContain('补读');
  expect(progress.find(item => item.file === '18-sheet.txt' && item.fragment === 1).label).toContain('待补读');
  expect(progress.filter(item => item.cached).every(item => item.label.includes('复用'))).toBe(true);
  expect(calls).toEqual(['17-slides.txt 字符 1–12000']);
  expect(failed.notes).toHaveLength(138);
  expect(failed.coverage[17]).toMatchObject({ total: 42, analyzed: 41, readError: true, failedFragments: [{ index: 1, locator: '17-slides.txt 字符 1–12000' }] });
  expect(failed.coverage[18]).toMatchObject({ total: 80, analyzed: 79, readError: true, failedFragments: [{ index: 1, locator: '18-sheet.txt 字符 1–12000', deferred: true }] });
  expect(failed.complete).toBe(false);
  const resumedProgress = [], resumedCalls = [];
  const complete = await restored.analyze(linked.id, 'reader', async item => { resumedCalls.push(item.locator); return item.locator; }, undefined, (_label, value) => resumedProgress.push(value));
  expect(resumedCalls).toEqual(['17-slides.txt 字符 1–12000', '18-sheet.txt 字符 1–12000']);
  expect(resumedProgress[0]).toMatchObject({ completed: 138, completedFiles: 17 });
  expect(resumedProgress.at(-1)).toMatchObject({ completed: 140, completedFiles: 19 });
  expect(resumedProgress.every((item, index) => !index || item.completed >= resumedProgress[index - 1].completed)).toBe(true);
  expect(complete.complete).toBe(true);
  // Old version notes remain on disk but are excluded from current progress.
  await fs.writeFile(path.join(input, '00-complete.txt'), 'changed'.repeat(2000));
  const changedProgress = [];
  await restored.analyze(linked.id, 'reader', async item => item.locator, undefined, (_label, value) => changedProgress.push(value));
  expect(changedProgress[0]).toMatchObject({ completed: 139, total: 141, completedFiles: 18 });
  expect(changedProgress.at(-1)).toMatchObject({ completed: 141, total: 141, completedFiles: 19 });
}, 30000);
it.each([
  { category: 'authentication' }, { httpStatus: 403 }, { category: 'quota' }, { httpStatus: 429 },
  { category: 'rate_limit' }, { httpStatus: 503 }, { providerResult: { category: 'quota' } }, {},
])('stops new analysis requests after a service failure %j', async detail => {
  const { input, linked, service } = await fixture();
  await fs.writeFile(path.join(input, 'parts.txt'), 'x'.repeat(25000));
  let calls = 0;
  const result = await service.analyze(linked.id, 'reader', async () => { calls++; throw Object.assign(new Error('Service unavailable'), detail); });
  expect(calls).toBe(1);
  expect(result.coverage[0]).toMatchObject({ total: 3, analyzed: 0, readError: true, failedFragments: [{ index: 1 }, { index: 2, deferred: true }, { index: 3, deferred: true }] });
}, 30000);
it('continues other fragments after an explicit content error without counting a failed file as complete', async () => {
  const { input, linked, service } = await fixture();
  await fs.writeFile(path.join(input, 'parts.txt'), 'x'.repeat(25000));
  let calls = 0; const progress = [];
  const result = await service.analyze(linked.id, 'reader', async item => {
    if (++calls === 1) throw Object.assign(new Error('Fragment too large'), { httpStatus: 400, category: 'context_limit' });
    return item.locator;
  }, undefined, (_label, value) => progress.push(value));
  expect(calls).toBe(3);
  expect(result.notes).toHaveLength(2);
  expect(progress.at(-1)).toMatchObject({ completed: 2, total: 3, completedFiles: 0 });
  expect(result.coverage[0]).toMatchObject({ analyzed: 2, total: 3, readError: true, failedFragments: [{ index: 1 }] });
}, 30000);
it.each([{ message: 'STUDIO_PAUSED' }, { code: 'PAUSED' }, { name: 'AbortError' }])('propagates pause instead of converting it into incomplete coverage %j', async detail => {
  const { input, linked, service } = await fixture();
  await fs.writeFile(path.join(input, 'parts.txt'), 'x'.repeat(25000));
  let calls = 0;
  await expect(service.analyze(linked.id, 'reader', async () => { calls++; throw Object.assign(new Error('Stopped'), detail); })).rejects.toMatchObject(detail);
  expect(calls).toBe(1);
}, 30000);
it('treats unreadable supported files as blockers even when their fragment count is zero', async () => {
  const { input, linked, service } = await fixture();
  const large = await fs.open(path.join(input, 'too-large.xlsx'), 'w');
  try { await large.truncate(257 * 1024 * 1024); } finally { await large.close(); }
  await fs.writeFile(path.join(input, 'empty.txt'), '');
  const result = await service.analyze(linked.id, 'reader', async () => { throw new Error('No model call should be made'); });
  expect(result.notes).toHaveLength(0);
  expect(result.complete).toBe(false);
  expect(result.coverage).toHaveLength(2);
  for (const row of result.coverage) expect(row).toMatchObject({ analyzed: 0, total: 0, readError: true });
  expect(result.coverage.find(row => row.file === 'too-large.xlsx').warnings.join()).toContain('256');
}, 30000);
