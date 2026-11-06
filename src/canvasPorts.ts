import type { Edge, Node } from '@xyflow/react';
import type { CanvasNodeData } from './types';
import { getOperation, inferOperation, type OperationInput } from './canvasOperations';
import { resolveOperationSources } from './canvasGraph';

type Card = Node<CanvasNodeData>;
export const inputHandle = (key: string) => `in:${key}`;
export const outputHandle = (kind: string) => `out:${kind}`;
export function outputKind(data: CanvasNodeData): string {
  if (data.kind === 'prompt') return 'text';
  if (data.kind === 'group') return 'images';
  if (['image', 'result'].includes(data.kind)) return 'image';
  return getOperation(inferOperation(data)).output;
}
export function acceptsPort(kind: string, role: OperationInput) {
  return role.kind === 'image' || role.kind === 'mask'
    ? ['image', 'images', 'layers'].includes(kind)
    : ['text', 'plan'].includes(kind);
}
export function portLimit(role: OperationInput) { return role.maxItems ?? (role.multiple ? 20 : 1); }

/** Resolve explicit handles first. Old untyped connections retain their original order.
 * Image groups and latest completed batches are expanded without changing their role. */
export function resolveNodePorts(nodes: Card[], edges: Edge[], target: Card) {
  const definition = getOperation(inferOperation(target.data));
  const ports: Record<string, Card[]> = Object.fromEntries(definition.inputs.map(r => [r.key, []]));
  const errors: string[] = [];
  const loose: Card[] = [];
  const expand = (card: Card, seen = new Set<string>()): Card[] => {
    if (seen.has(card.id)) return [];
    seen.add(card.id);
    return card.data.kind === 'group'
      ? nodes.filter(n => n.parentId === card.id).flatMap(n => expand(n, seen)) : [card];
  };
  for (const edge of edges.filter(e => e.target === target.id)) {
    const cards = resolveOperationSources(nodes, [...edges.filter(e => e.target !== target.id), edge], target.id).flatMap(n => expand(n));
    const key = edge.targetHandle?.startsWith('in:') ? edge.targetHandle.slice(3) : '';
    if (!key) { loose.push(...cards); continue; }
    const role = definition.inputs.find(r => r.key === key);
    if (!role) { errors.push(`接入口 ${key} 已不存在，请重新连接。`); continue; }
    for (const card of cards) {
      if (!acceptsPort(outputKind(card.data), role)) errors.push(`${role.label}的输入类型不匹配。`);
      else if (!ports[key].some(n => n.id === card.id)) ports[key].push(card);
    }
  }
  // Honor saved role choices from earlier versions instead of silently ignoring them.
  const assigned = new Set(Object.values(ports).flat().map(n => n.id));
  for (const role of definition.inputs) {
    const assetId = target.data.params?.[`${role.key}AssetId`];
    const card = loose.find(n => assetId && (n.data.assetId === assetId || n.id === assetId));
    if (card && !ports[role.key].length && acceptsPort(outputKind(card.data), role)) {
      ports[role.key].push(card); assigned.add(card.id);
    }
  }
  const unique = loose.filter((n, i) => !assigned.has(n.id) && loose.findIndex(x => x.id === n.id) === i);
  for (const card of unique) {
    const candidates = definition.inputs.filter(r => acceptsPort(outputKind(card.data), r) && r.kind !== 'mask');
    // Fill required empty roles before adding extra product angles to a multiple port.
    const role = candidates.find(r => r.required && !ports[r.key].length)
      || candidates.find(r => ports[r.key].length < portLimit(r));
    if (role) ports[role.key].push(card);
    else errors.push(`“${card.data.label}”没有可用接入口，请指定用途或移除连接。`);
  }
  for (const role of definition.inputs) if (ports[role.key].length > portLimit(role))
    errors.push(`${role.label}最多接入 ${portLimit(role)} 项，当前 ${ports[role.key].length} 项。`);
  return { ports, errors };
}

export function validateNodePorts(target: Card, resolved: ReturnType<typeof resolveNodePorts>) {
  const errors = [...resolved.errors];
  const definition = getOperation(inferOperation(target.data));
  for (const role of definition.inputs) {
    if ((resolved.ports[role.key]?.length || 0) > portLimit(role)) {
      const message = `${role.label}最多接入 ${portLimit(role)} 项，当前 ${resolved.ports[role.key].length} 项。`;
      if (!errors.includes(message)) errors.push(message);
    }
    const ownText = ['text', 'document', 'brand'].includes(role.kind) && !!target.data.prompt?.trim();
    if (role.required && !resolved.ports[role.key]?.length && !ownText &&
        !(definition.id === 'generate' && role.key === 'prompt' && resolved.ports.reference?.length))
      errors.push(`请接入${role.label}${role.kind === 'text' || role.kind === 'document' ? '，或填写文字内容' : ''}。`);
  }
  return errors;
}

/** Connected text is a complete prompt input; typing in the operation is optional. */
export function connectedNodePrompt(target: Card, resolved: ReturnType<typeof resolveNodePorts>) {
  return getOperation(inferOperation(target.data)).inputs
    .filter(role => ['text', 'document', 'brand'].includes(role.kind))
    .flatMap(role => (resolved.ports[role.key] || []).filter(node => node.data.prompt?.trim()).map(node => `${role.label}：\n${node.data.prompt}`))
    .join('\n');
}

export function connectionPortIssue(nodes: Card[], edges: Edge[], source: string, target: string, handle?: string | null) {
  const from = nodes.find(n => n.id === source), to = nodes.find(n => n.id === target);
  if (!from || !to) return '节点不存在。';
  if (!handle?.startsWith('in:')) return '';
  const role = getOperation(inferOperation(to.data)).inputs.find(r => inputHandle(r.key) === handle);
  if (!role || !acceptsPort(outputKind(from.data), role)) return '这个接入口不接受该类型，请连接对应的图片或文本。';
  const proposed = [...edges, { id: '__validate__', source, target, targetHandle: handle }];
  return resolveNodePorts(nodes, proposed, to).errors[0] || '';
}
