import type { Project } from './types';
/** Bound retained history per canvas; snapshots remain data, never live React nodes. */
export function retainedCanvasUndo(value?: Project['canvasUndo']): NonNullable<Project['canvasUndo']> {
  const result = { undo: (value?.undo || []).slice(-30), redo: (value?.redo || []).slice(-30) };
  while (JSON.stringify(result).length > 2 * 1024 * 1024 && (result.undo.length || result.redo.length)) {
    if (result.undo.length >= result.redo.length) result.undo.shift(); else result.redo.shift();
  }
  return result;
}
