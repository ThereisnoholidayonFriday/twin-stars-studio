import type { Asset, DocumentAsset, MaterialRole, Project } from './types';
import { projectFolders } from './projectResources';

export type MaterialCategory = 'product' | 'requirements' | 'reference' | 'other';
export const materialCategories = [['product', '产品'], ['requirements', '图需'], ['reference', '参考'], ['other', '其他']] as const;

/** Local catalogue hints only. Never infer product facts or approval from a filename. */
export function effectiveMaterialRole(item: Asset | DocumentAsset, project?: Project): MaterialRole | undefined {
  if (item.materialRole) return item.materialRole;
  // An edited/generated work is not a new source of product identity.
  if ('url' in item && (item.generatedByModelId || item.parentId || item.origin !== 'import')) return undefined;
  const location = item.folderSource?.path || ('relativePath' in item && item.relativePath) || item.name;
  // The nearest named component wins; a reference below a product directory stays a reference.
  for (const part of String(location).replace(/\\/g, '/').split('/').reverse()) {
    if (/图需|需求|设计任务|需求说明|\b(?:brief|requirements?)\b/i.test(part)) return 'requirements';
    if (/参考|竞品|灵感|情绪板|\b(?:reference|inspiration|moodboard)\b/i.test(part)) return 'reference';
    if (/培训|教程|\b(?:training|tutorial)\b/i.test(part)) return 'training';
    if (/产品|白底|实拍|原生|\b(?:product|packshot)\b/i.test(part)) return 'product';
  }
  const folder = project && projectFolders(project).find(folder => folder.id === item.folderSource?.folderId);
  if (folder?.category === '参考素材') return 'reference';
  return undefined;
}

export function materialCategory(item: Asset | DocumentAsset, project?: Project): MaterialCategory {
  const role = effectiveMaterialRole(item, project);
  return role === 'product' || role === 'requirements' || role === 'reference' ? role : 'other';
}
