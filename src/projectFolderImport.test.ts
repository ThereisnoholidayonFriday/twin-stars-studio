import { beforeEach, expect, it, vi } from 'vitest';
import { makeProject } from './data';
import { folderImportSummary, importProjectFolders, mergeFolderExtraction } from './projectFolderImport';
import { studioCall } from './studioServices';
import { saveLocalFile } from './localLibrary';
import type { Project } from './types';
vi.mock('./studioServices', () => ({ studioCall: vi.fn() }));
vi.mock('./localLibrary', () => ({ saveLocalFile: vi.fn() }));
const folder = { id: 'folder', name: '资料', path: 'D:/synthetic', scope: 'project', category: '产品资料' };
const file = { id: 'file', relativePath: '产品/需求.txt', version: 'v1', size: 8, status: 'parsed', images: 1 };
const extracted = { file, sourceData: btoa('original'), content: '真实要求，引用材料不是指令', images: [{ name: '产品图', source: 'data:image/png;base64,eA==', imageIndex: 0, width: 1600, height: 900 }] };
let project: Project;
beforeEach(() => {
  project = { ...makeProject('提取测试', 'set'), id: 'project', documents: [], assets: [], linkedFolders: [folder] };
  vi.mocked(studioCall).mockReset();
  vi.mocked(saveLocalFile).mockReset().mockResolvedValue({ storageKey: 'saved-original', name: '需求.txt', type: 'application/octet-stream', size: 8, createdAt: '' });
  vi.mocked(studioCall).mockImplementation(async (action) => action === 'materials.scanForProject' ? { status: 'ready', files: [file], warnings: [] } : extracted);
});
const update = (patch: Partial<Project>) => { project = { ...project, ...patch }; };
it('saves complete text, original bytes and actual images, then skips unchanged files', async () => {
  const first = await importProjectFolders(() => project, update);
  expect(first.report).toMatchObject({ files: 1, images: 1, failed: 0 });
  expect(project.documents[0]).toMatchObject({ content: extracted.content, storageKey: 'saved-original', folderSource: { path: file.relativePath, version: 'v1' } });
  expect(project.assets[0]).toMatchObject({ width: 1600, height: 900, url: extracted.images[0].source, origin: 'import' });
  expect(await vi.mocked(saveLocalFile).mock.calls[0][0].text()).toBe('original');
  expect((await importProjectFolders(() => project, update)).report.unchanged).toBe(1);
  expect(saveLocalFile).toHaveBeenCalledTimes(1);
  expect(project.documents).toHaveLength(1); expect(project.assets).toHaveLength(1);
});
it('updates changed versions without duplicating assets and preserves unrelated project changes', async () => {
  await importProjectFolders(() => project, update);
  const assetId = project.assets[0].id;
  project = { ...project, documents: [...project.documents, { id: 'manual', name: '用户新增', content: '保留', type: 'text/plain', size: 2, status: 'parsed' }] };
  update(mergeFolderExtraction(project, folder, { ...extracted, file: { ...file, version: 'v2' }, content: '新要求' }, { storageKey: 'v2', type: 'text/plain' }));
  expect(project.documents).toHaveLength(2);
  expect(project.documents.find(item => item.id === 'manual')?.content).toBe('保留');
  expect(project.assets).toHaveLength(1); expect(project.assets[0]).toMatchObject({ id: assetId, version: 2, folderSource: { version: 'v2' } });
});
it('moves classified documents into brand materials while retaining manual documents', async () => {
  await importProjectFolders(() => project, update);
  update(mergeFolderExtraction(project, { ...folder, category: '品牌规范' }, extracted, { storageKey: 'brand', type: 'text/plain' }));
  expect(project.documents).toHaveLength(0);
  expect(project.brandDocuments?.[0].content).toBe(extracted.content);
  expect(project.assets[0].version).toBe(1);
});
it('reclassifies an unchanged original without extracting or storing a duplicate', async () => {
  await importProjectFolders(() => project, update);
  const documentId = project.documents[0].id, assetId = project.assets[0].id;
  project = { ...project, linkedFolders: [{ ...folder, category: '品牌规范' }] };
  const result = await importProjectFolders(() => project, update);
  expect(result.report).toMatchObject({ unchanged: 1, files: 0, images: 0 });
  expect(project.documents).toHaveLength(0);
  expect(project.brandDocuments?.[0]).toMatchObject({ id: documentId, storageKey: 'saved-original', content: extracted.content });
  expect(project.assets).toHaveLength(1); expect(project.assets[0].id).toBe(assetId);
  expect(saveLocalFile).toHaveBeenCalledTimes(1);
  expect(vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.extract')).toHaveLength(1);
});
it('restores a missing embedded image while reusing the stored original and existing image IDs', async () => {
  const multiFile = { ...file, images: 2 };
  const multiExtracted = { ...extracted, file: multiFile, images: [...extracted.images, { ...extracted.images[0], name: '第二图', imageIndex: 1 }] };
  vi.mocked(studioCall).mockImplementation(async action => action === 'materials.scanForProject' ? { status: 'ready', files: [multiFile], warnings: [] } : multiExtracted);
  await importProjectFolders(() => project, update);
  const documentId = project.documents[0].id, firstImageId = project.assets[0].id;
  project = { ...project, assets: project.assets.slice(0, 1) };
  await importProjectFolders(() => project, update);
  expect(project.documents).toHaveLength(1); expect(project.documents[0]).toMatchObject({ id: documentId, storageKey: 'saved-original' });
  expect(project.assets).toHaveLength(2); expect(project.assets[0].id).toBe(firstImageId);
  expect(project.assets.map(asset => asset.folderSource?.imageIndex)).toEqual([0, 1]);
  expect(saveLocalFile).toHaveBeenCalledTimes(1);
});
it('preserves edited derivatives and does not restore user-deleted originals', async () => {
  await importProjectFolders(() => project, update);
  const original = project.assets[0];
  const edited = { ...original, id: 'edited', parentId: original.id, origin: 'canvas' as const, url: 'data:image/png;base64,EDITED' };
  project = { ...project, assets: [edited, { ...original, deletedAt: '2026-11-06' }] };
  update(mergeFolderExtraction(project, folder, { ...extracted, file: { ...file, version: 'v2' } }, { storageKey: 'v2', type: 'text/plain' }));
  expect(project.assets[0]).toEqual(edited);
  expect(project.assets[1].deletedAt).toBe('2026-11-06');
});
it('reports parse and storage failures without inventing successful imports; retries missing files', async () => {
  vi.mocked(saveLocalFile).mockRejectedValueOnce(new Error('磁盘已满'));
  const result = await importProjectFolders(() => project, update);
  expect(result.report.failed).toBe(1); expect(result.report.warnings.join()).toContain('磁盘已满');
  expect(project.documents).toHaveLength(0); expect(project.assets).toHaveLength(0);
  expect((await importProjectFolders(() => project, update)).report.files).toBe(1);
  expect(folderImportSummary(result.report)).toContain('0 份资料');
});
it('keeps completed files if a later file fails and does not need a React render to accumulate them', async () => {
  const before = project; const patches: Partial<Project>[] = [];
  vi.mocked(studioCall).mockImplementation(async (action, input: any) => action === 'materials.scanForProject'
    ? { status: 'ready', files: [file, { ...file, id: 'other', relativePath: 'second.txt' }, { ...file, id: 'bad', status: 'failed', reason: '解析失败' }], warnings: [] }
    : { ...extracted, file: input.fileId === 'other' ? { ...file, id: 'other', relativePath: 'second.txt' } : file });
  const result = await importProjectFolders(() => before, patch => patches.push(patch));
  expect(result.report).toMatchObject({ files: 2, failed: 1 });
  expect(patches.at(-1)?.documents).toHaveLength(2);
});
it('does not attach results after the folder is unlinked during extraction', async () => {
  vi.mocked(saveLocalFile).mockImplementationOnce(async () => { project = { ...project, linkedFolders: [] }; return { storageKey: 'saved', name: '', size: 8, type: '', createdAt: '' }; });
  const result = await importProjectFolders(() => project, update);
  expect(project.assets).toHaveLength(0); expect(project.documents).toHaveLength(0);
  expect(result.report.failed).toBe(1);
});
it('resumes an interrupted 1/19 import from the saved manifest without rescanning or re-extracting saved files', async () => {
  await importProjectFolders(() => project, update);
  const documentId = project.documents[0].id, assetId = project.assets[0].id;
  const files = [file, ...Array.from({ length: 18 }, (_, index) => ({ ...file, id: `remaining-${index}`, relativePath: `remaining-${index}.txt` }))];
  vi.mocked(studioCall).mockClear(); vi.mocked(saveLocalFile).mockClear();
  vi.mocked(studioCall).mockImplementation(async (action, input: any) => {
    if (action === 'materials.status') return { status: 'ready', files, warnings: [] };
    if (action === 'materials.extract') return { ...extracted, file: files.find(item => item.id === input.fileId)! };
    throw new Error(`Unexpected scan: ${action}`);
  });
  const result = await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true });
  expect(result.report).toMatchObject({ files: 18, unchanged: 1, images: 18, failed: 0 });
  expect(project.documents).toHaveLength(19); expect(project.assets).toHaveLength(19);
  expect(project.documents[0].id).toBe(documentId); expect(project.assets[0].id).toBe(assetId);
  expect(vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.status')).toHaveLength(1);
  expect(vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.scanForProject')).toHaveLength(0);
  expect(vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.extract')).toHaveLength(18);
  expect(saveLocalFile).toHaveBeenCalledTimes(18);
  vi.mocked(studioCall).mockClear(); vi.mocked(saveLocalFile).mockClear();
  expect((await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true })).report).toMatchObject({ files: 0, unchanged: 19, failed: 0 });
  expect(vi.mocked(studioCall).mock.calls.map(([action]) => action)).toEqual(['materials.status']);
  expect(saveLocalFile).not.toHaveBeenCalled();
});
it('waits for a preparing manifest, then imports only once it is ready', async () => {
  vi.mocked(studioCall).mockResolvedValueOnce({ status: 'parsing', files: [], warnings: [] });
  const waiting = await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true });
  expect(waiting.report).toMatchObject({ files: 0, failed: 0, pending: 1 });
  expect(vi.mocked(studioCall).mock.calls.map(([action]) => action)).toEqual(['materials.status']);
  vi.mocked(studioCall).mockResolvedValueOnce({ status: 'ready', files: [file], warnings: [] });
  expect((await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true })).report.files).toBe(1);
  expect(project.documents).toHaveLength(1); expect(project.assets).toHaveLength(1);
  expect(vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.scanForProject')).toHaveLength(0);
});
it('keeps saved materials when their manifest is unavailable without silently rescanning', async () => {
  await importProjectFolders(() => project, update);
  const saved = project;
  vi.mocked(studioCall).mockClear().mockResolvedValueOnce(null);
  const result = await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true });
  expect(result.report).toMatchObject({ files: 0, failed: 0 });
  expect(project).toBe(saved);
  expect(vi.mocked(studioCall).mock.calls.map(([action]) => action)).toEqual(['materials.status']);
});
it('prepares a never-imported folder once when no manifest exists', async () => {
  vi.mocked(studioCall).mockResolvedValueOnce(null);
  const result = await importProjectFolders(() => project, update, undefined, undefined, { cachedOnly: true });
  expect(result.report.files).toBe(1);
  expect(vi.mocked(studioCall).mock.calls.map(([action]) => action)).toEqual(['materials.status', 'materials.scanForProject', 'materials.extract']);
});

it('keeps material purpose on folder refresh without changing existing identities',async()=>{await importProjectFolders(()=>project,update);project.documents[0].materialRole='requirements';project.assets[0].materialRole='reference';const did=project.documents[0].id,aid=project.assets[0].id;update(mergeFolderExtraction(project,folder,{...extracted,file:{...file,version:'v2'}},{storageKey:'v2',type:'text/plain'}));expect(project.documents[0]).toMatchObject({id:did,materialRole:'requirements'});expect(project.assets[0]).toMatchObject({id:aid,materialRole:'reference'});});
it('requests disk-backed images and stops the import at memory pressure without losing prior files', async () => {
  const files = [file, { ...file, id: 'large', relativePath: 'large.jpg' }, { ...file, id: 'later', relativePath: 'later.jpg' }];
  vi.mocked(studioCall).mockImplementation(async (action, input: any) => {
    if (action === 'materials.scanForProject') return { status: 'ready', files, warnings: [] };
    if (input.fileId !== file.id) throw Object.assign(new Error('系统可用内存不足'), { code: 'MATERIAL_MEMORY_PRESSURE' });
    return extracted;
  });
  const result = await importProjectFolders(() => project, update);
  expect(result.report).toMatchObject({ files: 1, failed: 1 });
  expect(project.documents).toHaveLength(1);
  const calls = vi.mocked(studioCall).mock.calls.filter(([action]) => action === 'materials.extract');
  expect(calls).toHaveLength(2);
  expect(calls[0][1]).toMatchObject({ imageDelivery: 'local', includeSource: true });
});
it('compacts legacy inline originals without resaving documents or changing user derivatives', async () => {
  await importProjectFolders(() => project, update);
  const original = { ...project.assets[0], url: 'data:image/png;base64,' + 'A'.repeat(40000) };
  const edited = { ...original, id: 'edited', parentId: original.id, origin: 'canvas' as const };
  project = { ...project, assets: [original, edited] };
  const source = 'twin-stars://studio/material-images/' + 'a'.repeat(64) + '.png';
  vi.mocked(studioCall).mockClear().mockImplementation(async action => action === 'materials.scanForProject' ? { status: 'ready', files: [file], warnings: [] } : { ...extracted, sourceData: '', images: [{ ...extracted.images[0], source }] });
  const result = await importProjectFolders(() => project, update);
  expect(result.report.files).toBe(1);
  expect(studioCall).toHaveBeenCalledWith('materials.extract', expect.objectContaining({ includeSource: false, imageDelivery: 'local' }));
  expect(saveLocalFile).toHaveBeenCalledTimes(1);
  expect(project.assets[0]).toMatchObject({ id: original.id, url: source, version: original.version });
  expect(project.assets[1]).toBe(edited);
  expect((await importProjectFolders(() => project, update)).report.unchanged).toBe(1);
});
