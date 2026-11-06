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
