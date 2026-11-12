import type { Asset, DocumentAsset, MaterialRole, Project } from './types';
import { projectFolders } from './projectResources';
import { inferMaterialRole } from '../server/materialRole.mjs';

export type MaterialCategory = 'product' | 'requirements' | 'reference' | 'other';
export const materialCategories = [['product', '产品'], ['requirements', '图需'], ['reference', '参考'], ['other', '其他']] as const;

/** Local catalogue hints only. Never infer product facts or approval from a filename. */
export function effectiveMaterialRole(item: Asset | DocumentAsset, project?: Project): MaterialRole | undefined {
  if (item.materialRole) return item.materialRole;
  // An edited/generated work is not a new source of product identity.
  if ('url' in item && (item.generatedByModelId || item.parentId || item.origin !== 'import')) return undefined;
  const location = item.folderSource?.path || ('relativePath' in item && item.relativePath) || item.name;
  const inferred = inferMaterialRole(location);
  if (inferred) return inferred;
  const folder = project && projectFolders(project).find(folder => folder.id === item.folderSource?.folderId);
  if (folder?.category === '参考素材') return 'reference';
  return undefined;
}

export function materialCategory(item: Asset | DocumentAsset, project?: Project): MaterialCategory {
  const role = effectiveMaterialRole(item, project);
  return role === 'product' || role === 'requirements' || role === 'reference' ? role : 'other';
}
