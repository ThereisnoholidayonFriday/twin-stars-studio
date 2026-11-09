import type { Asset, DocumentAsset, Project } from './types';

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
