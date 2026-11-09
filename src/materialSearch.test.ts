import { expect, it } from 'vitest';
import { searchMaterials } from './materialSearch';
import type { DocumentAsset } from './types';
it('searches full text, refreshes changed records and preserves stable item identities', async () => {
  const doc: DocumentAsset = { id: 'doc', name: 'Manual', status: 'parsed', type: 'text/plain', size: 1, content: 'Long body NEEDLE' };
  expect(await searchMaterials([doc], 'needle', new AbortController().signal)).toEqual([doc]);
  doc.content = 'changed';
  expect(await searchMaterials([doc], 'needle', new AbortController().signal)).toEqual([]);
  expect(await searchMaterials([doc], 'MANUAL', new AbortController().signal)).toEqual([doc]);
});
it('rejects obsolete queries instead of allowing stale results to replace the current list', async () => {
  const controller = new AbortController(); controller.abort();
  await expect(searchMaterials([], 'old', controller.signal)).rejects.toThrow();
});
