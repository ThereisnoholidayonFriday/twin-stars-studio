import { describe, expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import type { CanvasNodeData } from './types';
import { canvasNodeOutputSettings, canvasReferenceTaskData, generationProgressEdges, plannedCanvasImageCount, replayCanvasResult, snapshotCanvasVisualInputs } from './canvasGeneration';
import { resolveOperationSize } from './canvasOperations';

const producer: Node<CanvasNodeData> = { id: 'generate', position: { x: 0, y: 0 }, data: { kind: 'generate', label: '图片生成', operation: 'generate', width: 1774, height: 887, resolution: '2K', modelId: 'new-model', prompt: 'new draft' } };
describe('canvas result regeneration', () => {
  it('counts every target in migration and replication without treating product or mask images as extra targets', () => {
    const references = [{ role: 'product' }, { role: 'product' }, { role: 'target' }, { role: 'target' }, { role: 'reference' }, { role: 'reference' }, { role: 'reference' }, { role: 'mask' }];
    expect(plannedCanvasImageCount('migrate', 3, references)).toBe(6);
    expect(plannedCanvasImageCount('replicate', 2, references)).toBe(6);
    expect(plannedCanvasImageCount('generate', 4, references)).toBe(4);
    expect(plannedCanvasImageCount('migrate', 1, [])).toBe(1);
    for (const invalid of [0, -1, 1.5, 5, Infinity, NaN]) expect(plannedCanvasImageCount('generate', invalid, references)).toBe(0);
  });
  it('reuses actual selected-result pixels and original settings despite later producer edits', () => {
    const result: CanvasNodeData = { kind: 'result', label: '结果', width: 1958, height: 803, generationPrompt: '原始提示词', generationSettings: { operation: 'generate', modelId: 'original-model', resolution: '4K', language: 'English', params: { quality: 'high' }, count: 2, references: [{ nodeId: 'ref', assetId: 'asset', role: 'reference' }] } };
    const replay = replayCanvasResult(producer, result);
    expect(replay.size).toMatchObject({ width: 1958, height: 803, source: 'custom', conflict: false });
    expect(replay).toMatchObject({ modelId: 'original-model', prompt: '原始提示词', resolution: '4K', count: 2, references: [{ nodeId: 'ref', assetId: 'asset', role: 'reference' }] });
    expect(producer.data.prompt).toBe('new draft');
    expect(producer.data.width).toBe(1774);
  });
  it('also preserves old results without a generation settings snapshot', () => {
    expect(replayCanvasResult(producer, { kind: 'result', label: 'old', width: 1464, height: 600, prompt: 'old prompt', generatedByModelId: 'old-model' })).toMatchObject({ size: { width: 1464, height: 600 }, modelId: 'old-model', prompt: 'old prompt' });
    expect(replayCanvasResult(producer, { kind: 'result', label: 'unloaded', width: 0, height: 0 }).size).toBeUndefined();
    expect(replayCanvasResult(producer, { kind: 'result', label: 'image-only', generationPrompt: '', prompt: 'later text' }).prompt).toBe('');
  });
  it('connects each temporary progress card to its actual producer and no unrelated nodes', () => {
    const cards: Node<CanvasNodeData>[] = [0, 1].map(index => ({ id: `progress-${index}`, position: { x: 400, y: index * 240 }, data: { kind: 'result', label: '正在生成', generationSourceId: producer.id } }));
    const edges = generationProgressEdges([producer], cards);
    expect(edges).toHaveLength(2);
    expect(edges[0]).toMatchObject({ source: 'generate', target: 'progress-0', sourceHandle: 'out:image', targetHandle: 'progress-input', selectable: false, deletable: false });
    expect(generationProgressEdges([], cards)).toEqual([]);
    expect(generationProgressEdges([producer], [])).toEqual([]);
  });
  it('preserves original pixels for a new reference branch and quick-edit through composer settings', () => {
    const source: CanvasNodeData = { kind: 'result', label: 'input', width: 1958, height: 803 };
    const task: CanvasNodeData = { kind: 'generate', label: 'reference task', ...canvasReferenceTaskData(source, 'image-model') };
    const settings = canvasNodeOutputSettings(task);
    expect(settings).toEqual({ sizeMode: 'original', resolution: 'original' });
    expect(resolveOperationSize({ ...settings, reference: { width: source.width!, height: source.height! } })).toMatchObject({ width: 1958, height: 803 });
    expect(task.modelId).toBe('image-model');
  });
  it('replays the original mask and rear-angle reference after the producer is edited', () => {
    const data: CanvasNodeData = { ...producer.data, selectionMask: 'data:old-mask', selectionMaskSourceId: 'source-a', angle: { mode: 'camera', rotation: 150, tilt: 5, zoom: 100, backReference: { url: 'data:old-back', name: 'old' } } };
    const visualInputs = snapshotCanvasVisualInputs(data);
    data.selectionMask = 'data:new-mask';
    data.selectionMaskSourceId = 'source-b';
    data.angle!.backReference!.url = 'data:new-back';
    const savedResult: CanvasNodeData = { kind: 'result', label: 'result', generationSettings: { operation: 'angle', params: {}, count: 1, visualInputs } };
    const replay = replayCanvasResult({ ...producer, data }, savedResult);
    expect(replay.visualInputs).toMatchObject({ selectionMask: 'data:old-mask', selectionMaskSourceId: 'source-a', angle: { backReference: { url: 'data:old-back' } } });
  });
  it('keeps the absence of a mask or angle across save/load instead of inheriting later producer edits', () => {
    const visualInputs = JSON.parse(JSON.stringify(snapshotCanvasVisualInputs(producer.data)));
    const edited = { ...producer, data: { ...producer.data, selectionMask: 'data:new-mask', angle: { mode: 'camera' as const, rotation: 90, tilt: 0, zoom: 100 } } };
    const replay = replayCanvasResult(edited, { kind: 'result', label: 'plain result', generationSettings: { operation: 'generate', params: {}, count: 1, visualInputs } });
    expect(replay.visualInputs).toEqual({});
  });
});
