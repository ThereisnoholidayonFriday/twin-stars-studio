import type { Edge, Node } from '@xyflow/react';
import type { CanvasNodeData } from './types';
import { AVAILABLE_OPERATIONS, getOperation, isAvailableOperation, normalizeOperationParams, type OperationId } from './canvasOperations';
import { inputHandle, connectionPortIssue } from './canvasPorts';

export const canvasNodeToolSchema = () => AVAILABLE_OPERATIONS.map(op => ({
  operation: op.id, description: op.description, inputs: op.inputs, output: op.output, execution: op.execution, params: op.params,
}));
export type AgentNodeDraft = { operation: OperationId; label?: string; prompt?: string; params?: Record<string, unknown>; inputs: Record<string, string[]> };

/** A provider-neutral JSON tool. Validation is atomic; creating a draft never calls a model. */
export function createAgentNodeDrafts(value: unknown, sourceNodes: Node<CanvasNodeData>[], makeId: () => string) {
  if (!Array.isArray(value) || value.length > 8) throw new Error('每次最多创建 8 个节点。');
  const nodes: Node<CanvasNodeData>[] = [], edges: Edge[] = [];
  for (const draft of value as AgentNodeDraft[]) {
    if (!draft || !isAvailableOperation(draft.operation) || typeof draft.inputs !== 'object' || !draft.inputs || Array.isArray(draft.inputs)) throw new Error('节点类型或输入角色无效。');
    if (Object.keys(draft).some(k => !['operation', 'label', 'prompt', 'params', 'inputs'].includes(k))) throw new Error('节点草稿含未允许的字段。');
    if (draft.label !== undefined && (typeof draft.label !== 'string' || !draft.label.trim() || draft.label.length > 160)) throw new Error('节点名称无效。');
    if (draft.prompt !== undefined && (typeof draft.prompt !== 'string' || draft.prompt.length > 30000)) throw new Error('节点提示词无效。');
    const op = getOperation(draft.operation);
    const params = normalizeOperationParams(op.id, draft.params);
    if (draft.params !== undefined && (!draft.params || Array.isArray(draft.params) || typeof draft.params !== 'object' || Object.keys(draft.params).some(k => !op.params.some(p => p.key === k) || params[k] !== draft.params![k]))) throw new Error('节点参数超出范围或不属于该功能。');
    const node: Node<CanvasNodeData> = { id: makeId(), type: 'studio', position: { x: 0, y: nodes.length * 600 }, data: { kind: op.id === 'detail' ? 'detail' : 'generate', operation: op.id, label: draft.label || op.label, prompt: draft.prompt || '', params, outputSizeMode: 'auto', resolution: '2K' } };
    for (const [role, ids] of Object.entries(draft.inputs)) {
      if (!op.inputs.some(r => r.key === role) || !Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !sourceNodes.some(n => n.id === id)) || new Set(ids).size !== ids.length) throw new Error('节点引用了未知素材或输入角色。');
      for (const source of ids) {
        const issue = connectionPortIssue([...sourceNodes, node], edges, source, node.id, inputHandle(role));
        if (issue) throw new Error(issue);
        edges.push({ id: makeId(), source, target: node.id, targetHandle: inputHandle(role), type: 'default' });
      }
    }
    nodes.push(node);
  }
  return { nodes, edges };
}
