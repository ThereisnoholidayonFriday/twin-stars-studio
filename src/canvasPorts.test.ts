import { expect, it } from 'vitest';
import type { Node, Edge } from '@xyflow/react';
import type { CanvasNodeData } from './types';
import { resolveNodePorts, validateNodePorts, connectedNodePrompt, connectionPortIssue } from './canvasPorts';
import { createAgentNodeDrafts } from './canvasAgentNodes';
import { parseDetailPlan } from './canvasOperationTasks';
import { parseLayerPlan } from './canvasLayers';
const image = (id: string): Node<CanvasNodeData> => ({ id, position: { x: 0, y: 0 }, data: { kind: 'image', label: id, url: `data:${id}` } });
const operation = (id: string, op: string): Node<CanvasNodeData> => ({ id, position: { x: 0, y: 0 }, data: { kind: 'generate', label: op, operation: op } });
it('executes a connected complete text prompt without any local prompt or image reference', () => {
 const task = operation('generate', 'generate');
 const text: Node<CanvasNodeData> = { id: 'txt', position: { x: 0, y: 0 }, data: { kind: 'prompt', label: '导入方案', prompt: '【任务定义】最终1464×600像素。\n保留产品结构。' } };
 const resolved = resolveNodePorts([text, task], [{ id: 'text-input', source: 'txt', target: 'generate', sourceHandle: 'out:text' }], task);
 expect(task.data.prompt).toBeUndefined();
 expect(validateNodePorts(task, resolved)).toEqual([]);
 expect(connectedNodePrompt(task, resolved)).toContain(text.data.prompt);
});
it('assigns product/scene independently of edge order and preserves multiple product angles', () => {
 const task = operation('task', 'migrate'); const nodes = [image('product1'), image('product2'), image('scene'), task];
 const edges: Edge[] = [{ id: 's', source: 'scene', target: 'task', targetHandle: 'in:target' }, { id: 'p', source: 'product2', target: 'task', targetHandle: 'in:product' }, { id: 'q', source: 'product1', target: 'task', targetHandle: 'in:product' }];
 const resolved = resolveNodePorts(nodes, edges, task);
 expect(resolved.ports.product.map(n => n.id)).toEqual(['product2','product1']); expect(resolved.ports.target[0].id).toBe('scene'); expect(validateNodePorts(task,resolved)).toEqual([]);
});
it('legacy edges fill required roles first, and saved explicit asset roles are honored', () => {
 const task = operation('task','compose'), p=image('p'), b=image('b'); p.data.assetId='product'; b.data.assetId='background';
 task.data.params={productAssetId:'product',backgroundAssetId:'background'};
 const resolved=resolveNodePorts([p,b,task],[{id:'b',source:'b',target:'task'},{id:'p',source:'p',target:'task'}],task);
 expect(resolved.ports.product[0].id).toBe('p'); expect(resolved.ports.background[0].id).toBe('b');
});
it('rejects type mismatch, role overflow and missing specific roles before execution', () => {
 const task=operation('t','repair'), text=image('text'); text.data={kind:'prompt',label:'文字',prompt:'hello'};
 expect(connectionPortIssue([task,text],[],'text','t','in:source')).toContain('类型');
 const nodes=[task,image('a'),image('b')];
 expect(connectionPortIssue(nodes,[{id:'a',source:'a',target:'t',targetHandle:'in:source'}],'b','t','in:source')).toContain('最多');
 const migrate=operation('m','migrate');
 expect(validateNodePorts(migrate,resolveNodePorts([migrate,image('p')],[{id:'p',source:'p',target:'m',targetHandle:'in:product'}],migrate)).join('')).toContain('迁移目标');
});
it('expands a completed upstream batch into the bound role, excluding stale results', () => {
 const source=operation('g','generate'), target=operation('c','compose'), a=image('a'), b=image('b'); a.data.kind=b.data.kind='result';a.data.outputBatchId=b.data.outputBatchId='batch';b.data.stale=true;
 const resolved=resolveNodePorts([source,target,a,b],[{id:'a',source:'g',target:'a'},{id:'b',source:'g',target:'b'},{id:'c',source:'g',target:'c',targetHandle:'in:product'}],target);
 expect(resolved.ports.product.map(n=>n.id)).toEqual(['a']);
});
it('allows any JSON-capable assistant to create typed drafts without executing and blocks unknown IDs', () => {
 let i=0;const id=()=>String(++i);const source=image('source');
 const result=createAgentNodeDrafts([{operation:'repair',params:{repairScope:'image'},inputs:{source:['source']}}],[source],id);
 expect(result.nodes[0].data.operation).toBe('repair');expect(result.edges[0].targetHandle).toBe('in:source');expect(result.nodes[0].data.modelId).toBeUndefined();
 expect(()=>createAgentNodeDrafts([{operation:'repair',inputs:{source:['unknown']}}],[source],id)).toThrow();
 expect(()=>createAgentNodeDrafts([{operation:'angle',params:{rotation:999},inputs:{source:['source']}}],[source],id)).toThrow();
});
it('rejects incomplete plans and out-of-bounds OCR instead of inventing outputs', () => {
 expect(parseDetailPlan('{"pages":[{"title":"主图","prompt":"白色背景"}]}',1)).toHaveLength(1);
 expect(()=>parseDetailPlan('{"pages":[]}',6)).toThrow();
 expect(()=>parseLayerPlan('{"parts":[],"texts":[{"text":"X","x":0.9,"y":0,"width":0.5,"height":0.1}]}')).toThrow();
});
