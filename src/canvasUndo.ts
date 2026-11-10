import type { Project } from './types';
import { LARGE_VALUE_LENGTH } from './workspaceCodec';

// The storage codec writes large strings once and stores short references in
// snapshots. Never stringify the original image bytes to measure that metadata.
const METADATA_LIMIT = 2 * 1024 * 1024;
function metadataSize(value: unknown, budget: number): number {
  const queue = [value], seen = new WeakSet<object>();
  let size = 0;
  while (queue.length && size <= budget) {
    const item = queue.pop();
    if (typeof item === 'string') size += item.length >= LARGE_VALUE_LENGTH ? 96 : item.length * 2 + 2;
    else if (item && typeof item === 'object') {
      if (seen.has(item)) continue;
      seen.add(item); size += 2;
      for (const [key, child] of Object.entries(item)) { size += key.length * 2 + 4; queue.push(child); }
    } else size += 16;
  }
  return size;
}
/** Bound retained history per canvas; snapshots remain data, never live React nodes. */
export function retainedCanvasUndo(value?: Project['canvasUndo']): NonNullable<Project['canvasUndo']> {
  const result = { undo: (value?.undo || []).slice(-30), redo: (value?.redo || []).slice(-30) };
  // Account once per snapshot; stop once over budget. Old histories with large
  // graphs are bounded without repeatedly serializing every remaining entry.
  const sizes = new Map<object, number>();
  const cost = (snapshot: object) => {
    let size = sizes.get(snapshot);
    if (size === undefined) { size = metadataSize(snapshot, METADATA_LIMIT); sizes.set(snapshot, size); }
    return size;
  };
  let total = [...result.undo, ...result.redo].reduce((sum, snapshot) => sum + cost(snapshot), 0);
  while (total > METADATA_LIMIT && (result.undo.length || result.redo.length)) {
    const removed = result.undo.length >= result.redo.length ? result.undo.shift()! : result.redo.shift()!;
    total -= cost(removed);
  }
  return result;
}
