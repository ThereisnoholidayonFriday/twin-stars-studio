import { it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { zipSync, strToU8 } from 'fflate';
import { buildSourceRefreshPreview, validateSourceRefreshPreview } from '../desktop/source-refresh-preview.cjs';
import { evidenceRecords, evidencePackets } from '../desktop/evidence-package.cjs';
import { hash } from '../desktop/service-storage.cjs';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';

const roots = [], readers = [];
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => hash(JSON.stringify(canonical(value)));
const write = async (root, relative, value) => { const target = path.join(root, relative); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, JSON.stringify(value)); };

async function fixture(rows, extra = {}) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-source-preview-')); roots.push(profile);
  const runId = 'run-preview', root = path.join(profile, 'skill-runs', runId);
  const project = { id: 'project-preview', linkedFolders: [{ id: 'folder-one', name: '资料' }], ...extra };
  const models = [{ id: 'model-one', modelId: 'fixture', baseUrl: 'https://models.example/v1', apiKey: 'fixture-secret' }];
  const oldJob = { id: runId, projectId: project.id, input: structuredClone(project), models, settings: { analysisModelId: 'model-one' }, prompt: '使用原始资料', evidenceImages: [] };
  const notes = { notes: [], coverage: rows.map(row => ({ folderId: row.folderId, fileId: row.fileId, relativePath: row.relativePath, file: row.relativePath, fileSha256: row.fileSha256, version: row.version, parseStatus: 'parsed' })) };
  await write(root, 'studio-job.json', oldJob);
  await write(root, 'inputs/source-texts.json', rows);
  await write(root, 'inputs/reading-notes.json', notes);
  const records = evidenceRecords(rows), packets = evidencePackets(records), bindings = [];
  for (const packet of packets) {
    const name = `inputs/evidence/${packet.id}.json`; await write(root, name, packet);
    bindings.push({ path: name, sha256: hash(await fs.readFile(path.join(root, name))) });
  }
  await write(root, 'inputs/evidence-index.json', { packets: bindings, contentHash: fingerprint(records) });
  await write(root, 'control/workflow_state.json', { state_revision: 8, approvals: { plan: { valid: true }, production: { valid: true, asset_ids: ['A1', 'A2'] } }, attempts: [{ attempt_id: 'original-attempt' }] });
  return { profile, root, runId, project, oldJob, models, settings: {} };
}

function row(name, text, overrides = {}) {
  const sha = hash(text), fileId = hash(name), version = hash([name, sha, 'studio-materials-3']);
  return { folderId: 'folder-one', fileId, relativePath: name, source: name, locator: `${name} 字符 1–${text.length}`,
    sourceId: `${fileId}:0`, kind: 'text', text, sourceStart: 0, sourceEnd: text.length,
    fileSha256: sha, version, materialRole: 'unspecified', ...overrides };
}

function materialMock(rows) {
  return {
    preflight: vi.fn(async () => ({ readable: true })),
    prepare: vi.fn(async folderId => ({ id: folderId, status: 'ready', updatedAt: new Date().toISOString(), warnings: [], files:
      [...new Map(rows.map(item => [item.fileId, { id: item.fileId, relativePath: item.relativePath, sha256: item.fileSha256, version: item.version,
        fragments: rows.filter(other => other.fileId === item.fileId).length, status: 'parsed', warnings: [] }])).values()] })),
    fragments: vi.fn(async (_folderId, fileId, start, count, version) => rows.filter(item => item.fileId === fileId && item.version === version).slice(start, start + count)),
    analyze: vi.fn(() => { throw new Error('Model analysis must not run during preview'); }),
  };
}

async function runFiles(root) {
  const result = {};
  async function visit(dir) { for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name); if (entry.isDirectory()) await visit(file); else result[path.relative(root, file)] = hash(await fs.readFile(file));
  } }
  await visit(root); return result;
}

afterEach(async () => {
  for (const reader of readers.splice(0)) await reader.close();
  for (const root of roots.splice(0)) {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('studio-source-preview-')) throw new Error('Unexpected cleanup path');
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

it('previews an old signed Office parser migration with exact before/after location and no run mutations', async () => {
  const name = '图需文档/HY21BDC图需 (1).xlsx', fileSha256 = hash('unchanged Office bytes');
  const before = row(name, '工作表 图需\nF9: 双重锁定&#10;稳固角度', { fileSha256, version: hash([name, fileSha256, 'studio-materials-3']), materialRole: 'requirements' });
  const after = { ...before, text: '工作表 图需\nF9: 双重锁定\n稳固角度', version: hash([name, fileSha256, 'studio-materials-3-office-xml-text-1']), locations: [{ offset: 7, end: 30, label: '工作表 图需 · F9' }] };
  const args = await fixture([before]), materials = materialMock([after]), beforeFiles = await runFiles(args.root), inputBefore = JSON.stringify(args.project);
  const result = await buildSourceRefreshPreview({ ...args, materials });
  expect(result.migration.required).toBe(true);
  expect(result.summary.changed).toBe(1);
  expect(result.files[0].before.snippet.text).toContain('&#10;');
  expect(result.files[0].after.snippet.text).toContain('双重锁定\n稳固角度');
  expect(result.files[0].after.snippet.locator).toContain('F9');
  expect(result.affected.controls).toContain('copy_master');
  expect(result.affected.approvals).toContain('options');
  expect(result.additionalAnalysis.exactCost).toBeNull();
  expect(result.canConfirm).toBe(true);
  expect(validateSourceRefreshPreview(result, result.version)).toBe(result);
  expect(materials.analyze).not.toHaveBeenCalled();
  expect(await runFiles(args.root)).toEqual(beforeFiles);
  expect(JSON.stringify(args.project)).toBe(inputBefore);
  expect(JSON.stringify(result)).not.toContain('fixture-secret');
});

it('classifies reused/changed/added/removed and remains stable across derived manifest timestamps', async () => {
  const old = [row('reuse.txt', '原样'), row('change.txt', '旧句'), row('remove.txt', '移除')];
  const args = await fixture(old), materials = materialMock([old[0], row('change.txt', '新句'), row('added.txt', '新增')]);
  const first = await buildSourceRefreshPreview({ ...args, materials }), second = await buildSourceRefreshPreview({ ...args, materials });
  expect(first.summary).toEqual({ reused: 1, changed: 1, added: 1, removed: 1, unreadable: 0 });
  expect(first.version).toBe(second.version);
  expect(first.additionalAnalysis.candidateFiles).toHaveLength(2);
  expect(first.additionalAnalysis.removedSources).toHaveLength(1);
});

it('reads every fragment in bounded batches and shows the actual late difference', async () => {
  const text = 'x'.repeat(18 * 12000) + '旧句', next = 'x'.repeat(18 * 12000) + '新句';
  const original = row('large.txt', text), args = await fixture([original]);
  const rows = Array.from({ length: 19 }, (_, index) => ({ ...row('large.txt', next), sourceStart: index * 12000, sourceEnd: Math.min(next.length, (index + 1) * 12000),
    text: next.slice(index * 12000, (index + 1) * 12000), locator: `large.txt 字符 ${index * 12000}` }));
  const materials = materialMock(rows), result = await buildSourceRefreshPreview({ ...args, materials });
  expect(materials.fragments.mock.calls.map(call => [call[2], call[3]])).toEqual([[0, 16], [16, 3]]);
  expect(result.files[0].after.textCharacters).toBe(next.length);
  expect(result.files[0].after.snippet.start).toBeGreaterThan(210000);
  expect(result.files[0].before.snippet.text).toContain('旧句');
  expect(result.files[0].after.snippet.text).toContain('新句');
});

it('rejects stale confirmation after source, input or control revision changes', async () => {
  const original = row('brief.txt', '原文'), args = await fixture([original]), materials = materialMock([original]);
  const first = await buildSourceRefreshPreview({ ...args, materials });
  const newInput = await buildSourceRefreshPreview({ ...args, project: { ...args.project, language: 'English' }, materials });
  expect(() => validateSourceRefreshPreview(newInput, first.version)).toThrow('预览已过期');
  await write(args.root, 'control/workflow_state.json', { state_revision: 9, attempts: [{ attempt_id: 'still-preserved' }] });
  const newControl = await buildSourceRefreshPreview({ ...args, materials });
  expect(() => validateSourceRefreshPreview(newControl, first.version)).toThrow('预览已过期');
  const newSource = await buildSourceRefreshPreview({ ...args, materials: materialMock([row('brief.txt', '另一句')]) });
  expect(() => validateSourceRefreshPreview(newSource, newControl.version)).toThrow('预览已过期');
});

it('reports unreadable folders without falsely classifying their files as removed', async () => {
  const args = await fixture([row('brief.txt', '原文')]), materials = materialMock([]);
  materials.preflight.mockRejectedValue(Object.assign(new Error('授权暂不可用'), { code: 'SOURCE_UNREADABLE' }));
  const result = await buildSourceRefreshPreview({ ...args, materials });
  expect(result.summary).toMatchObject({ unreadable: 1, removed: 0 });
  expect(result.canConfirm).toBe(false);
  expect(result.warnings.join(' ')).toContain('SOURCE_UNREADABLE');
  expect(() => validateSourceRefreshPreview(result, result.version)).toThrow('不可读取');
  expect(materials.prepare).not.toHaveBeenCalled();
});

it('discloses corrupt legacy records and preserves the original failure files', async () => {
  const original = row('brief.txt', '原文'), args = await fixture([original]);
  const sourcePath = path.join(args.root, 'inputs', 'source-texts.json');
  await fs.writeFile(sourcePath, '{broken');
  const result = await buildSourceRefreshPreview({ ...args, materials: materialMock([original]) });
  expect(result.baselineReadable).toBe(false);
  expect(result.warnings.join(' ')).toContain('旧记录 JSON 无法读取');
  expect(result.additionalAnalysis.required).toBe(true);
  expect(await fs.readFile(sourcePath, 'utf8')).toBe('{broken');
  await write(args.root, 'inputs/source-texts.json', { wrong: 'shape' });
  await write(args.root, 'inputs/evidence-index.json', { packets: { wrong: 'shape' } });
  const invalid = await buildSourceRefreshPreview({ ...args, materials: materialMock([original]) });
  expect(invalid.baselineReadable).toBe(false);
  expect(invalid.warnings.join(' ')).toContain('结构不可读取');
});

it('parses an uploaded Office original locally into cell-located exact text without model calls', async () => {
  const bytes = Buffer.from(zipSync(Object.fromEntries(Object.entries({
    'xl/workbook.xml': '<workbook><sheets><sheet name="图需" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="F9" t="inlineStr"><is><t>双重锁定&#10;稳固角度</t></is></c></row></sheetData></worksheet>',
  }).map(([key, value]) => [key, strToU8(value)]))));
  const document = { id: 'doc-one', name: '图需.xlsx', sourceData: bytes.toString('base64'), materialRole: 'requirements' };
  const old = { ...row(document.name, '工作表 图需\nF9: 双重锁定&#10;稳固角度'), folderId: undefined, sourceId: 'doc-one:0', fileSha256: hash(bytes), version: hash(bytes), materialRole: 'requirements' };
  const args = await fixture([old], { linkedFolders: [], documents: [document] }), materials = materialMock([]);
  const result = await buildSourceRefreshPreview({ ...args, materials });
  expect(result.files[0].after.snippet.text).toContain('双重锁定\n稳固角度');
  expect(result.files[0].after.snippet.locator).toContain('F9');
  expect(result.files[0].after.fileSha256).toBe(hash(bytes));
  expect(result.summary.changed).toBe(1);
  expect(materials.analyze).not.toHaveBeenCalled();
  expect(materials.prepare).not.toHaveBeenCalled();
});

it('blocks unreadable newly added attachments instead of advertising a complete preview', async () => {
  const args = await fixture([], { linkedFolders: [] });
  const result = await buildSourceRefreshPreview({ ...args, project: { ...args.project, documents: [{ id: 'empty', name: '图需.xlsx' }] }, materials: materialMock([]) });
  expect(result.canConfirm).toBe(false);
  expect(result.summary.unreadable).toBe(1);
  expect(result.files[0].after.error).toContain('不可读取');
});

it('marks a remote image reference as not content-verified without downloading or reusing unknown pixels', async () => {
  const asset = { id: 'remote-product', name: '产品图', origin: 'import', materialRole: 'product', url: 'https://images.example/product.png' };
  const args = await fixture([], { linkedFolders: [], assets: [asset] });
  const result = await buildSourceRefreshPreview({ ...args, materials: materialMock([]) });
  expect(result.files[0].status).toBe('changed');
  expect(result.files[0].reasons).toContain('remote_content_unverified');
  expect(result.files[0].after.contentVerified).toBe(false);
  expect(result.additionalAnalysis.required).toBe(true);
});

it('blocks empty parsed files and fragment versions that change during preview', async () => {
  const original = row('brief.txt', '原文'), args = await fixture([original]), empty = materialMock([original]);
  const manifest = await empty.prepare('folder-one'); manifest.files[0].fragments = 0; empty.prepare.mockResolvedValue(manifest);
  const unreadable = await buildSourceRefreshPreview({ ...args, materials: empty });
  expect(unreadable.canConfirm).toBe(false);
  expect(unreadable.files[0].after.error).toContain('未提取');
  const changed = materialMock([original]); changed.fragments.mockResolvedValue([{ ...original, version: 'changed-during-read' }]);
  const inconsistent = await buildSourceRefreshPreview({ ...args, materials: changed });
  expect(inconsistent.canConfirm).toBe(false);
  expect(inconsistent.files[0].after.error).toContain('版本已变化');
});

it('keeps reference-only changes separate from product fact controls', async () => {
  const original = row('参考/reference.txt', '自然光', { materialRole: 'reference' }), args = await fixture([original]);
  const result = await buildSourceRefreshPreview({ ...args, materials: materialMock([row(original.relativePath, '柔和自然光', { materialRole: 'reference' })]) });
  expect(result.affected.controls).toContain('directions');
  expect(result.affected.controls).not.toContain('product_master');
  expect(result.affected.scope).toBe('requires_revalidation');
  expect(result.affected.retained).toContain('generation_budget');
});

it('discloses possible paid analysis for model changes and confirmed-option control revalidation even when files are reused', async () => {
  const original = row('brief.txt', '原文', { materialRole: 'requirements' }), args = await fixture([original]), materials = materialMock([original]);
  const models = [{ ...args.models[0], modelId: 'new-analysis-model' }];
  const changedModel = await buildSourceRefreshPreview({ ...args, models, materials });
  expect(changedModel.summary.reused).toBe(1);
  expect(changedModel.changes.observationModels).toBe(true);
  expect(changedModel.additionalAnalysis.required).toBe(true);
  expect(changedModel.additionalAnalysis.candidateFiles).toHaveLength(1);
  const approved = await buildSourceRefreshPreview({ ...args, oldJob: { ...args.oldJob, optionsSource: { type: 'user_message' } }, materials });
  expect(approved.additionalAnalysis.controlRevalidationMayCallModel).toBe(true);
  expect(approved.additionalAnalysis.required).toBe(true);
  expect(approved.additionalAnalysis.exactCalls).toBeNull();
  expect(materials.analyze).not.toHaveBeenCalled();
});

it('uses the real local material cache to detect an edited file while keeping run state byte-identical', async () => {
  const args = await fixture([]), input = path.join(args.profile, 'local-input'); await fs.mkdir(input);
  const reader = createFolderReader(args.profile); readers.push(reader);
  const linked = await reader.grant(input, args.project.id), service = createMaterialService(args.profile, reader);
  await fs.writeFile(path.join(input, 'brief.txt'), '原文');
  const manifest = await service.prepare(linked.id), file = manifest.files[0];
  const fragment = await service.fragment(linked.id, file.id, 0);
  args.project.linkedFolders = [linked]; args.oldJob.input.linkedFolders = [linked];
  await write(args.root, 'inputs/source-texts.json', [fragment]);
  await write(args.root, 'inputs/reading-notes.json', { notes: [], coverage: [{ ...file, file: file.relativePath, folderId: linked.id, fileId: file.id, fileSha256: file.sha256 }] });
  await fs.writeFile(path.join(input, 'brief.txt'), '实际更新后的文案');
  const analyze = vi.spyOn(service, 'analyze'), before = await runFiles(args.root);
  const result = await buildSourceRefreshPreview({ ...args, materials: service });
  expect(result.files[0].status).toBe('changed');
  expect(result.files[0].after.snippet.text).toBe('实际更新后的文案');
  expect(await runFiles(args.root)).toEqual(before);
  expect(analyze).not.toHaveBeenCalled();
  const repeat = await buildSourceRefreshPreview({ ...args, materials: service });
  expect(result.version).toBe(repeat.version);
});
