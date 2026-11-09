import type { Asset, DocumentAsset } from './types';
import { materialSource } from './projectMaterials';
type Material = Asset | DocumentAsset;
const cache = new WeakMap<Material, { name: string; source: string; content: string; normalized: string }>();
function text(item: Material) {
  const source = materialSource(item), content = 'content' in item ? item.content || '' : '';
  let value = cache.get(item);
  if (!value || value.name !== item.name || value.source !== source || value.content !== content) {
    value = { name: item.name, source, content, normalized: `${item.name} ${source} ${content}`.toLocaleLowerCase() };
    cache.set(item, value);
  }
  return value.normalized;
}
/** Cached full-text fields with a short time slice, cancellable between records. */
export async function searchMaterials<T extends Material>(items: T[], query: string, signal: AbortSignal): Promise<T[]> {
  const term = query.trim().toLocaleLowerCase();
  signal.throwIfAborted();
  if (!term) return items;
  const result: T[] = [];
  let deadline = performance.now() + 6;
  for (const item of items) {
    signal.throwIfAborted();
    if (text(item).includes(term)) result.push(item);
    if (performance.now() >= deadline) { await new Promise(resolve => setTimeout(resolve, 0)); signal.throwIfAborted(); deadline = performance.now() + 6; }
  }
  return result;
}
