import type { Project } from './types';

/** Apply only the changes made by this session to shared collections. Two
 * background canvases may finish in the same React batch from older snapshots. */
export function mergeSharedPatch(current: Project, patch: Partial<Project>, base?: Project): Partial<Project> {
  if (!base) return patch;
  const next = { ...patch };
  for (const key of ['assets', 'documents', 'messages'] as const) {
    const values = patch[key]; if (!values) continue;
    const old = new Map<string, unknown>(base[key].map(item => [item.id,item]));
    const incoming = new Map<string, {id:string}>(values.map(item => [item.id,item]));
    const removed = new Set([...old.keys()].filter(id => !incoming.has(id)));
    const changed = new Map([...incoming].filter(([id,value]) => old.get(id) !== value));
    const combined = current[key].filter(item => !removed.has(item.id)).map(item => changed.get(item.id) || item);
    const ids = new Set(combined.map(item => item.id));
    for(const item of values) if(!old.has(item.id) && !ids.has(item.id)) {combined.push(item);ids.add(item.id);}
    Object.assign(next,{[key]:combined});
  }
  return next;
}
