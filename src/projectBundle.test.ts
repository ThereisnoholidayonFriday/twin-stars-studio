import { it, expect, vi, beforeEach } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { makeProject } from './data';
import { createProjectBundle, importProjectBundle } from './projectBundle';
import { readLocalFile, saveLocalFile, removeLocalFile } from './localLibrary';
vi.mock('./localLibrary', () => ({ readLocalFile: vi.fn(), saveLocalFile: vi.fn(), removeLocalFile: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); vi.mocked(readLocalFile).mockResolvedValue(new Blob(['original bytes'])); vi.mocked(saveLocalFile).mockResolvedValue({ storageKey: 'fresh', name: 'doc.pdf', type: 'application/pdf', size: 14, createdAt: '' }); });
const project = () => ({ ...makeProject('Portable', 'fine', false), documents: [{ id: 'doc', name: 'doc.pdf', type: 'application/pdf', size: 14, content: 'parsed', status: 'parsed' as const, storageKey: 'source-key' }] });
it('round trips originals without transplanting file bindings or run permissions', async () => {
  const source = project(); const bundle = await createProjectBundle(source);
  const result = await importProjectBundle(new File([bundle.bytes], 'project.zip'));
  expect(result.project.documents[0]).toMatchObject({ storageKey: 'fresh', content: 'parsed' });
  expect(result.project.id).not.toBe(source.id); expect(result.project.autoRunPaused).toBe(true);
  expect(source.documents[0].storageKey).toBe('source-key'); expect(result.missing).toEqual([]);
});
it('lists parsed originals missing at export rather than treating text as a complete backup', async () => {
  vi.mocked(readLocalFile).mockResolvedValue(null);
  const bundle = await createProjectBundle(project()); expect(bundle.missing).toEqual(['documents: doc.pdf']);
  const result = await importProjectBundle(new File([bundle.bytes], 'project.zip'));
  expect(result.missing).toEqual(['documents: doc.pdf']); expect(saveLocalFile).not.toHaveBeenCalled();
});
it('rejects corrupted bytes, duplicate bindings and traversal entries before saving any original', async () => {
  const bundle = await createProjectBundle(project());
  for (const kind of ['corrupt', 'duplicate', 'traversal']) {
    const entries = unzipSync(bundle.bytes);
    if (kind === 'corrupt') entries['originals/0.bin'] = strToU8('tampered');
    if (kind === 'traversal') entries['../escape'] = strToU8('outside');
    if (kind === 'duplicate') { const manifest = JSON.parse(strFromU8(entries['bundle.json'])); manifest.entries.push(manifest.entries[0]); entries['bundle.json'] = strToU8(JSON.stringify(manifest)); }
    await expect(importProjectBundle(new File([zipSync(entries) as Uint8Array<ArrayBuffer>], 'broken.zip'))).rejects.toThrow();
    expect(saveLocalFile).not.toHaveBeenCalled();
  }
});
it('rolls back newly saved originals when a later storage write fails', async () => {
  const source = project(); source.documents.push({ ...source.documents[0], id: 'second' });
  const bundle = await createProjectBundle(source);
  vi.mocked(saveLocalFile).mockResolvedValueOnce({ storageKey: 'first', name: 'doc.pdf', type: 'application/pdf', size: 14, createdAt: '' }).mockRejectedValueOnce(Error('disk full'));
  await expect(importProjectBundle(new File([bundle.bytes], 'project.zip'))).rejects.toThrow('disk full');
  expect(removeLocalFile).toHaveBeenCalledWith('first');
});
