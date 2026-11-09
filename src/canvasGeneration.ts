import type { Edge, Node } from '@xyflow/react';
import type { CanvasNodeData, AngleSettings } from './types';
import { createOperationParams, inferOperation, type OperationId, type OperationSize, type Resolution } from './canvasOperations';
import { outputHandle, outputKind } from './canvasPorts';

export type CanvasGenerationSettings = {
  operation: OperationId;
  modelId?: string;
  params: Record<string, unknown>;
  resolution?: string;
  language?: string;
  count: number;
  references?: { nodeId: string; role: string; assetId?: string }[];
  visualInputs?: { angle?: AngleSettings; selectionMask?: string; selectionMaskSourceId?: string };
};

/** Count is per target, matching requestCanvasModel; a valid batch can exceed four images. */
export function plannedCanvasImageCount(operation: OperationId, count: number, references: readonly { role?: string }[] = []) {
  if (!Number.isInteger(count) || count < 1 || count > 4) return 0;
  const targetRole = operation === 'migrate' ? 'target' : operation === 'replicate' ? 'reference' : undefined;
  return count * (targetRole ? Math.max(1, references.filter(reference => reference.role === targetRole).length) : 1);
}

/** An empty object deliberately records that a run had no mask or angle input. */
export function snapshotCanvasVisualInputs(data: CanvasNodeData): NonNullable<CanvasGenerationSettings['visualInputs']> {
  return {
    ...(data.angle ? { angle: { ...data.angle, ...(data.angle.backReference ? { backReference: { ...data.angle.backReference } } : {}) } } : {}),
    ...(typeof data.selectionMask === 'string' ? { selectionMask: data.selectionMask } : {}),
    ...(typeof data.selectionMaskSourceId === 'string' ? { selectionMaskSourceId: data.selectionMaskSourceId } : {}),
  };
}

/** Keep original pixel settings intact in both the composer and execution. */
export function canvasNodeOutputSettings(data: CanvasNodeData) {
  return {
    sizeMode: data.outputSizeMode || (data.sizeMode === 'manual' ? 'custom' as const : 'auto' as const),
    resolution: (['original', '1K', '2K', '4K'].includes(data.resolution || '') ? data.resolution : '2K') as Resolution,
  };
}

export function canvasReferenceTaskData(source: CanvasNodeData, modelId?: string): Partial<CanvasNodeData> {
  return { operation: 'generate', params: createOperationParams('generate'), modelId, outputSizeMode: 'original', resolution: 'original', width: source.width || 1024, height: source.height || 1024 };
}
export type CanvasGenerationReplay = CanvasGenerationSettings & {
  nodeId: string;
  prompt?: string;
  size?: OperationSize;
};

/** A retry belongs to the selected result, even if its producer was edited later. */
export function replayCanvasResult(producer: Node<CanvasNodeData>, result: CanvasNodeData): CanvasGenerationReplay {
  const saved = result.generationSettings as CanvasGenerationSettings | undefined;
  const width = result.width, height = result.height;
  const hasSize = [width, height].every(value => Number.isInteger(value) && Number(value) > 0 && Number(value) <= 16384);
  return {
    nodeId: producer.id,
    operation: saved?.operation || inferOperation(producer.data),
    modelId: saved?.modelId || (typeof result.generatedByModelId === 'string' ? result.generatedByModelId : producer.data.modelId),
    params: { ...(saved?.params || producer.data.params || {}) },
    resolution: saved?.resolution || producer.data.resolution,
    language: saved?.language || producer.data.language,
    count: saved?.count || producer.data.count || 1,
    references: saved?.references,
    visualInputs: saved?.visualInputs ? snapshotCanvasVisualInputs({ ...producer.data, angle: saved.visualInputs.angle, selectionMask: saved.visualInputs.selectionMask, selectionMaskSourceId: saved.visualInputs.selectionMaskSourceId }) : snapshotCanvasVisualInputs(producer.data),
    prompt: result.generationPrompt ?? result.prompt,
    ...(hasSize ? { size: { width: width!, height: height!, source: 'custom' as const, sourceLabel: '上一张图片实际像素', conflict: false, warnings: [] } } : {}),
  };
}

/** Progress cards are transient; their edges must never be saved as graph inputs. */
export function generationProgressEdges(nodes: Node<CanvasNodeData>[], cards: Node<CanvasNodeData>[]): Edge[] {
  return cards.flatMap(card => {
    const source = nodes.find(node => node.id === card.data.generationSourceId);
    return source ? [{ id: `edge-${card.id}`, source: source.id, sourceHandle: outputHandle(outputKind(source.data)), target: card.id, targetHandle: 'progress-input', animated: true, selectable: false, deletable: false }] : [];
  });
}
