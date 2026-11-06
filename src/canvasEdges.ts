import type { Edge } from '@xyflow/react';
import type { Project } from './types';
import { outputHandle, outputKind } from './canvasPorts';

/** Legacy connections had no handle ID. Resolve them to the current visible
 * output without changing graph ownership or the target's input role. */
export function visibleCanvasEdges(nodes: Project['nodes'], edges: Edge[]): Edge[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  return edges.map(edge => {
    const source = byId.get(edge.source);
    if (!source || edge.sourceHandle) return edge;
    if (['generate', 'detail', 'prompt'].includes(source.data.kind))
      return { ...edge, sourceHandle: outputHandle(outputKind(source.data)) };
    return edge;
  });
}
