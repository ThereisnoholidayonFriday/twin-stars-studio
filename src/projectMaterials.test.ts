import { expect, it } from 'vitest';
import { makeProject } from './data';
import { materialImageKind, materialSource, projectMaterialDocuments, reusableImageIds } from './projectMaterials';
import type { Asset, DocumentAsset } from './types';
const document: DocumentAsset = { id: 'brief', name: '需求', size: 1, type: 'text/plain', status: 'parsed', content: '原文' };
const asset: Asset = { id: 'image', name: '产品', url: 'data:image/png;base64,x', width: 10, height: 10, version: 1, status: 'source', origin: 'import', createdAt: '', folderSource: { folderId: 'folder', folderName: '资料', path: '培训.pptx', version: 'version', imageIndex: 0, importedAt: '' } };
it('exposes product, brand, reference and brand-resource documents without copying duplicate references', () => {
  const project = { ...makeProject('素材', 'set'), documents: [document], brandDocuments: [{ ...document, id: 'brand' }], researchDocuments: [{ ...document, id: 'research' }, document], brandFontDocuments: [{ ...document, id: 'font' }], brandLogoDocuments: [{ ...document, id: 'logo' }] };
  expect(projectMaterialDocuments(project).map(item => item.id)).toEqual(['brief', 'brand', 'research', 'font', 'logo']);
  expect(projectMaterialDocuments(project)[0]).toBe(document);
});
it('keeps original image identities and only limits selected references, never the browsable collection', () => {
  const images = Array.from({ length: 140 }, (_, index) => ({ ...asset, id: 'image-' + index }));
  const snapshot = JSON.stringify(images);
  const selected = reusableImageIds(['image-0'], [...images, { ...asset, id: 'deleted', deletedAt: 'today' }]);
  expect(selected).toHaveLength(128); expect(new Set(selected).size).toBe(128);
  expect(images).toHaveLength(140); expect(JSON.stringify(images)).toBe(snapshot);
  expect(reusableImageIds(['image-0'], [images[0], images[1]])).toEqual(['image-0', 'image-1']);
});
it('shows document image provenance without pretending embedded pictures are original standalone products', () => {
  expect(materialImageKind(asset)).toBe('文档图片'); expect(materialSource(asset)).toBe('资料/培训.pptx');
  expect(materialImageKind({ ...asset, folderSource: { ...asset.folderSource!, path: '产品.png' } })).toBe('原图');
  expect(materialImageKind({ ...asset, origin: 'canvas', parentId: asset.id })).toBe('项目作品');
});
