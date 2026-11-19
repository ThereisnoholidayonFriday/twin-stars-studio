import type { Project } from './types';
import { projectFolders } from './projectResources';

/** Apply only the changes made by this session to shared collections. Two
 * background canvases may finish in the same React batch from older snapshots. */
export function mergeSharedPatch(current: Project, patch: Partial<Project>, base?: Project): Partial<Project> {
  if (!base) return patch;
  const next = { ...patch };
  for (const key of ['assets', 'documents', 'messages', 'assetFolderReferences', 'productionReviews', 'productionBlocks', 'requirements'] as const) {
    const values = patch[key]; if (!values) continue;
    const old = new Map<string, unknown>((base[key] || []).map(item => [item.id,item]));
    const incoming = new Map<string, {id:string}>(values.map(item => [item.id,item]));
    const removed = new Set([...old.keys()].filter(id => !incoming.has(id)));
    const changed = new Map([...incoming].filter(([id,value]) => old.get(id) !== value));
    const combined = (current[key] || []).filter(item => !removed.has(item.id)).map(item => changed.get(item.id) || item);
    const ids = new Set(combined.map(item => item.id));
    for(const item of values) if(!old.has(item.id) && !ids.has(item.id)) {combined.push(item);ids.add(item.id);}
    Object.assign(next,{[key]:combined});
  }
  if (patch.linkedFolders) {
    const old = new Map(projectFolders(base).map(folder => [folder.id, folder]));
    const incoming = new Map(patch.linkedFolders.map(folder => [folder.id, folder]));
    const removed = new Set([...old.keys()].filter(id => !incoming.has(id)));
    const changed = new Map([...incoming].filter(([id, folder]) => JSON.stringify(old.get(id)) !== JSON.stringify(folder)));
    const combined = projectFolders(current).filter(folder => !removed.has(folder.id)).map(folder => changed.get(folder.id) || folder);
    const ids = new Set(combined.map(folder => folder.id));
    for (const folder of patch.linkedFolders) if (!old.has(folder.id) && !ids.has(folder.id)) { combined.push(folder); ids.add(folder.id); }
    next.linkedFolders = combined;
    next.linkedFolder = undefined;
  }
  return next;
}
