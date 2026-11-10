import { expect, it } from 'vitest';
import { makeProject } from './data';
import { materialImageKind, materialSource, newCanvasMaterials, projectMaterialDocuments, reusableImageIds } from './projectMaterials';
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
it('skips existing canvas materials and duplicate image bytes without copying or mutating resources', () => {
  const other = { ...asset, id: 'other', url: 'data:image/png;base64,y' };
  const duplicate = { ...asset, id: 'same-bytes', name: '另一个文件名' };
  const project = { ...makeProject('画布', 'fine'), assets: [asset, other, duplicate], documents: [document], nodes: [{id:'present',position:{x:1,y:2},data:{kind:'image' as const,label:'已改名',assetId:asset.id,url:asset.url}}] };
  const first = newCanvasMaterials(project, [asset, other, duplicate], [document]);
  expect(first.skipped).toBe(2);
  expect(first.items.map(item => item.assetId || item.sourceDocumentId)).toEqual(['other', 'brief']);
  expect(first.items[0].url).toBe(other.url);
  expect(project.nodes).toHaveLength(1);
  project.nodes.push(...first.items.map((data, index) => ({ id:'added-'+index,position:{x:0,y:0},data })) as typeof project.nodes);
  const again = newCanvasMaterials(project, [asset, other], [document]);
  expect(again).toEqual({items:[],skipped:3});
});
it('keeps canvas scopes independent and allows reinsertion after the node is removed', () => {
  const project = { ...makeProject('分画布', 'fine'), assets:[asset],documents:[document],nodes:[] };
  expect(newCanvasMaterials(project, [asset], [document]).items).toHaveLength(2);
  expect(newCanvasMaterials({...project,assets:[{...asset,deletedAt:'today'}]}, [asset], []).items).toEqual([]);
});
it('recognizes legacy document nodes, tracks renamed or edited imports, and permits different files with identical names', () => {
  const other = {...document,id:'other',content:'不同正文'};
  const project = {...makeProject('文档', 'fine'),documents:[document,other],nodes:[{id:'legacy',position:{x:0,y:0},data:{kind:'prompt' as const,label:document.name,prompt:document.content}}]};
  expect(newCanvasMaterials(project, [], [document,other]).items.map(item=>item.sourceDocumentId)).toEqual(['other']);
  project.nodes[0].data = {...project.nodes[0].data,label:'改名',prompt:'用户修改',sourceDocumentId:document.id} as typeof project.nodes[0]['data'];
  expect(newCanvasMaterials(project, [], [document]).skipped).toBe(1);
});
