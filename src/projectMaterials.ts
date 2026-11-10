import type { Asset, CanvasNodeData, DocumentAsset, Project } from './types';
import { isActiveItem } from './lifecycle';

/** One view over existing project resources; selecting a resource never copies it. */
export function projectMaterialDocuments(project: Project): DocumentAsset[] {
  return [...new Map([
    ...project.documents, ...(project.brandDocuments || []), ...(project.researchDocuments || []),
    ...(project.brandFontDocuments || []), ...(project.brandLogoDocuments || []),
  ].map(document => [document.id, document])).values()];
}

export function materialSource(item: Asset | DocumentAsset) {
  const source = item.folderSource;
  return source ? `${source.folderName}/${source.path}` : '项目内上传或制作';
}

export function materialImageKind(asset: Asset) {
  if (!asset.folderSource || asset.parentId || asset.generatedByModelId || asset.origin !== 'import') return asset.origin === 'import' ? '上传图片' : '项目作品';
  return /\.(png|jpe?g|webp|gif|tiff?|bmp)$/i.test(asset.folderSource.path) ? '原图' : '文档图片';
}

export function reusableImageIds(current: string[], selected: Asset[], limit = 128) {
  return [...new Set([...current, ...selected.filter(asset => !asset.deletedAt && !asset.archivedAt).map(asset => asset.id)])].slice(0, limit);
}

/** Called against the latest canvas at insertion time, including repeated clicks.
 * Compare identity/bytes, never filenames: unrelated files may share a name. */
export function newCanvasMaterials(project: Project, images: Asset[], documents: DocumentAsset[]) {
  const imageIds = new Set(images.map(asset => asset.id));
  const documentIds = new Set(documents.map(document => document.id));
  const existingImages = project.nodes.filter(node => node.data.kind === 'image' || node.data.kind === 'result');
  const seenImageIds = new Set(existingImages.map(node => node.data.assetId).filter(Boolean));
  const seenUrls = new Set(existingImages.map(node => node.data.url).filter(Boolean));
  const prompts = project.nodes.filter(node => node.data.kind === 'prompt');
  const seenDocuments = new Set(prompts.map(node => node.data.sourceDocumentId).filter(Boolean));
  const items: CanvasNodeData[] = [];
  let skipped = 0;
  for (const asset of project.assets) {
    if (!imageIds.has(asset.id) || !isActiveItem(asset) || !asset.url) continue;
    if (seenImageIds.has(asset.id) || seenUrls.has(asset.url)) { skipped++; continue; }
    seenImageIds.add(asset.id); seenUrls.add(asset.url);
    items.push({ kind: 'image', label: asset.name, assetId: asset.id, url: asset.url, width: asset.width, height: asset.height, locked: true });
  }
  for (const document of projectMaterialDocuments(project)) {
    if (!documentIds.has(document.id) || !document.content?.trim()) continue;
    const legacyMatch = prompts.some(node => !node.data.sourceDocumentId && node.data.label === document.name && node.data.prompt === document.content);
    if (seenDocuments.has(document.id) || legacyMatch) { skipped++; continue; }
    seenDocuments.add(document.id);
    items.push({ kind: 'prompt', label: document.name, prompt: document.content, sourceDocumentId: document.id });
  }
  return { items, skipped };
}
