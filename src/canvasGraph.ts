import type { Edge, Node } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
import type { CanvasGenerationSettings } from "./canvasGeneration";

type CanvasNode = Node<CanvasNodeData>;
export type GraphFragment = { nodes: CanvasNode[]; edges: Edge[] };

/** A function node passes its latest completed batch to downstream nodes, not its configuration. */
export function resolveOperationSources(
  nodes: CanvasNode[],
  edges: Edge[],
  targetId: string,
) {
  return edges
    .filter((edge) => edge.target === targetId)
    .flatMap((edge) => {
      const source = nodes.find((node) => node.id === edge.source);
      if (!source) return [];
      if (!["generate", "detail"].includes(source.data.kind)) return [source];
      const outputs = edges
        .filter((item) => item.source === source.id && item.target !== targetId)
        .map((item) => nodes.find((node) => node.id === item.target))
        .filter(
          (node): node is CanvasNode =>
            !!node && ["result", "prompt"].includes(node.data.kind),
        );
      const latest = outputs.at(-1);
      if (!latest) return [];
      return (
        latest.data.outputBatchId
          ? outputs.filter(
              (node) => node.data.outputBatchId === latest.data.outputBatchId,
            )
          : [latest]
      ).filter((node) => !node.data.stale);
    })
    .filter(
      (node, index, all) =>
        all.findIndex((item) => item.id === node.id) === index,
    );
}

export function worldPosition(node: CanvasNode, nodes: CanvasNode[]) {
  const point = { ...node.position },
    seen = new Set([node.id]);
  let parent = nodes.find((item) => item.id === node.parentId);
  while (parent && !seen.has(parent.id)) {
    seen.add(parent.id);
    point.x += parent.position.x;
    point.y += parent.position.y;
    parent = nodes.find((item) => item.id === parent!.parentId);
  }
  return point;
}

/** Include descendants of selected groups, but never external connections. */
export function captureSelection(
  nodes: CanvasNode[],
  edges: Edge[],
  ids: string[],
): GraphFragment {
  const included = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes)
      if (
        node.parentId &&
        included.has(node.parentId) &&
        !included.has(node.id)
      ) {
        included.add(node.id);
        changed = true;
      }
  }
  return structuredClone({
    nodes: nodes
      .filter((node) => included.has(node.id))
      .map((node) =>
        node.parentId && !included.has(node.parentId)
          ? {
              ...node,
              parentId: undefined,
              extent: undefined,
              hidden: false,
              position: worldPosition(node, nodes),
            }
          : node,
      ),
    edges: edges.filter(
      (edge) => included.has(edge.source) && included.has(edge.target),
    ),
  });
}

export function pasteFragment(
  fragment: GraphFragment,
  offset = { x: 64, y: 64 },
  makeId: () => string = () => crypto.randomUUID(),
): GraphFragment {
  const ids = new Map(fragment.nodes.map((node) => [node.id, makeId()]));
  const remapReference = (id: string) => ids.get(id) || id;
  const remapParams = (params: Record<string, unknown> | undefined) => {
    if (!params) return;
    // Legacy role bindings accept either an asset ID or a canvas node ID.
    for (const [key, value] of Object.entries(params))
      if (key.endsWith('AssetId') && typeof value === 'string') params[key] = remapReference(value);
  };
  const remaining = [...fragment.nodes],
    nodes: CanvasNode[] = [];
  // React Flow requires parents before their children.
  while (remaining.length) {
    const index = remaining.findIndex(
      (node) =>
        !node.parentId ||
        !remaining.some((parent) => parent.id === node.parentId),
    );
    const node = remaining.splice(Math.max(0, index), 1)[0];
    const parentId = node.parentId ? ids.get(node.parentId) : undefined;
    const data = structuredClone(node.data);
    if (typeof data.selectionMaskSourceId === 'string') data.selectionMaskSourceId = remapReference(data.selectionMaskSourceId);
    remapParams(data.params);
    const settings = data.generationSettings as CanvasGenerationSettings | undefined;
    if (settings) {
      if (Array.isArray(settings.references)) settings.references = settings.references.map(reference => ({ ...reference, nodeId: remapReference(reference.nodeId) }));
      if (settings.visualInputs?.selectionMaskSourceId) settings.visualInputs.selectionMaskSourceId = remapReference(settings.visualInputs.selectionMaskSourceId);
      remapParams(settings.params);
    }
    nodes.push({
      ...structuredClone(node),
      id: ids.get(node.id)!,
      parentId,
      position: parentId
        ? { ...node.position }
        : { x: node.position.x + offset.x, y: node.position.y + offset.y },
      selected: !parentId,
      dragging: false,
      data: {
        ...data,
        sidebarSourceId: node.data.sidebarSourceId
          ? ids.get(node.data.sidebarSourceId)
          : undefined,
        primaryReferenceId:
          ids.get(String(node.data.primaryReferenceId)) || undefined,
        ...(Array.isArray(node.data.inputImageIds)
          ? {
              inputImageIds: node.data.inputImageIds
                .map((id) => ids.get(String(id)))
                .filter(Boolean),
            }
          : {}),
      },
    });
  }
  return {
    nodes,
    edges: fragment.edges.map((edge) => ({
      ...structuredClone(edge),
      id: makeId(),
      source: ids.get(edge.source)!,
      target: ids.get(edge.target)!,
      selected: false,
    })),
  };
}

function size(node: CanvasNode) {
  return {
    width:
      Number(node.measured?.width || node.style?.width) ||
      (node.data.kind === "group" ? 650 : 480),
    height:
      Number(node.measured?.height || node.style?.height) ||
      (node.data.kind === "group" ? 480 : 340),
  };
}

/** Place newly created result cards clear of existing cards and other outputs. */
export function placeOutputNodes(
  outputs: CanvasNode[],
  existing: CanvasNode[],
) {
  const bounds = (node: CanvasNode, all: CanvasNode[]) => {
    const point = worldPosition(node, all);
    const picture = ["image", "result"].includes(node.data.kind);
    const width = Number(node.measured?.width) || (picture ? 420 : 340);
    const height =
      Number(node.measured?.height) ||
      (picture
        ? Math.min(620, (420 * (node.data.height || 1024)) / (node.data.width || 1024)) + 50
        // Long imported text reaches InlineInput's 380px maximum, plus heading
        // and card chrome. Reserve that space until React Flow measures it.
        : node.data.kind === 'prompt' ? 480 : 260);
    return { ...point, width, height };
  };
  const occupied = existing
    .filter((node) => !node.hidden && node.data.kind !== "group")
    .map((node) => bounds(node, existing));
  return outputs.map((output) => {
    const box = bounds(output, outputs);
    let overlaps;
    do {
      overlaps = occupied.filter(
        (other) =>
          box.x < other.x + other.width + 24 &&
          box.x + box.width + 24 > other.x &&
          box.y < other.y + other.height + 24 &&
          box.y + box.height + 24 > other.y,
      );
      if (overlaps.length)
        box.y =
          Math.max(...overlaps.map((other) => other.y + other.height)) + 48;
    } while (overlaps.length);
    occupied.push(box);
    return { ...output, position: { x: box.x, y: box.y } };
  });
}

export function outputPosition(
  node: CanvasNode,
  nodes: CanvasNode[],
  edges: Edge[],
) {
  const origin = worldPosition(node, nodes),
    dimensions = size(node);
  const outgoing = edges
    .filter((edge) => edge.source === node.id)
    .map((edge) => nodes.find((item) => item.id === edge.target));
  const hasConsumer = outgoing.some(
    (target) => target && ["generate", "detail"].includes(target.data.kind),
  );
  const historyOffset =
    outgoing.filter((target) => target?.data.kind === "result").length * 40;
  return hasConsumer
    ? { x: origin.x, y: origin.y + dimensions.height + 80 + historyOffset }
    : { x: origin.x + dimensions.width + 100, y: origin.y + historyOffset };
}

/** Lay out root cards by dependency depth; group children retain their relative positions. */
export function layoutGraph(
  nodes: CanvasNode[],
  edges: Edge[],
  selectedIds: string[] = [],
): CanvasNode[] {
  const chosen = new Set(selectedIds);
  const roots = nodes.filter((node) =>
    chosen.size
      ? chosen.has(node.id) && !hasChosenAncestor(node, nodes, chosen)
      : !node.parentId,
  );
  if (!roots.length) return nodes;
  const rootIds = new Set(roots.map((node) => node.id));
  const rootOf = (id: string) => {
    let node = nodes.find((item) => item.id === id);
    const seen = new Set<string>();
    while (node?.parentId && !rootIds.has(node.id) && !seen.has(node.id)) {
      seen.add(node.id);
      node = nodes.find((item) => item.id === node!.parentId);
    }
    return node?.id;
  };
  const links = edges
    .map((edge) => [rootOf(edge.source), rootOf(edge.target)] as const)
    .filter(
      ([from, to]) =>
        from && to && from !== to && rootIds.has(from) && rootIds.has(to),
    );
  const depth = new Map<string, number>(),
    pending = new Set(rootIds);
  while (pending.size) {
    const ready = [...pending].filter(
      (id) => !links.some(([from, to]) => to === id && pending.has(from!)),
    );
    // Imported cyclic graphs still get a usable, finite layout.
    if (!ready.length) {
      for (const id of pending) depth.set(id, 0);
      break;
    }
    for (const id of ready) {
      depth.set(
        id,
        Math.max(
          0,
          ...links
            .filter(([, to]) => to === id)
            .map(([from]) => (depth.get(from!) || 0) + 1),
        ),
      );
      pending.delete(id);
    }
  }
  const positions = new Map<string, { x: number; y: number }>();
  let x = Math.min(...roots.map((node) => worldPosition(node, nodes).x));
  const top = Math.min(...roots.map((node) => worldPosition(node, nodes).y));
  for (let column = 0; column <= Math.max(...depth.values()); column++) {
    const cards = roots
      .filter((node) => depth.get(node.id) === column)
      .sort((a, b) => worldPosition(a, nodes).y - worldPosition(b, nodes).y);
    let y = top;
    for (const node of cards) {
      const parent = nodes.find((item) => item.id === node.parentId);
      const origin = parent ? worldPosition(parent, nodes) : { x: 0, y: 0 };
      positions.set(node.id, { x: x - origin.x, y: y - origin.y });
      y += size(node).height + 72;
    }
    x += Math.max(0, ...cards.map((node) => size(node).width)) + 120;
  }
  return nodes.map((node) =>
    positions.has(node.id)
      ? { ...node, position: positions.get(node.id)! }
      : node,
  );
}

export function alignNodes(
  nodes: CanvasNode[],
  ids: string[],
  axis: "left" | "top",
) {
  const included = new Set(ids);
  const chosen = nodes.filter(
    (node) =>
      included.has(node.id) && !hasChosenAncestor(node, nodes, included),
  );
  if (chosen.length < 2) return nodes;
  const coordinate = axis === "left" ? "x" : "y";
  const target = Math.min(
    ...chosen.map((node) => worldPosition(node, nodes)[coordinate]),
  );
  const positions = new Map(
    chosen.map((node) => [
      node.id,
      {
        ...node.position,
        [coordinate]:
          node.position[coordinate] +
          target -
          worldPosition(node, nodes)[coordinate],
      },
    ]),
  );
  return nodes.map((node) =>
    positions.has(node.id)
      ? { ...node, position: positions.get(node.id)! }
      : node,
  );
}
function hasChosenAncestor(
  node: CanvasNode,
  nodes: CanvasNode[],
  chosen: Set<string>,
) {
  const seen = new Set<string>();
  let parent = node.parentId;
  while (parent && !seen.has(parent)) {
    if (chosen.has(parent)) return true;
    seen.add(parent);
    parent = nodes.find((item) => item.id === parent)?.parentId;
  }
  return false;
}
