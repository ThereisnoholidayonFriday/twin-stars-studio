import type { Edge, Node } from "@xyflow/react";
import type { Asset, CanvasNodeData } from "./types";
import { isLegacyCanvasPreview } from "./canvasLegacy";

type StudioNode = Node<CanvasNodeData>;
export type CanvasDragPositions = Record<string, {
  position: { x: number; y: number };
  dragging?: boolean;
}>;

/** Overlay only live drag coordinates; canonical async edits remain authoritative. */
export function applyCanvasDragPositions(nodes: StudioNode[], positions: CanvasDragPositions): StudioNode[] {
  let changed = false;
  const next = nodes.map(node => {
    const drag = positions[node.id];
    if (!drag) return node;
    const dragging = drag.dragging ?? node.dragging;
    if (node.position.x === drag.position.x && node.position.y === drag.position.y && node.dragging === dragging) return node;
    changed = true;
    return { ...node, position: { ...drag.position }, ...(drag.dragging === undefined ? {} : { dragging }) };
  });
  return changed ? next : nodes;
}

type Inputs = { imageNodes: StudioNode[]; pendingSources: StudioNode[]; resolved?: { ports: Record<string, StudioNode[]> } };
type Preview = { id: string; url: unknown; label: string; assetId: unknown; width?: number; height?: number };
type Options = {
  nodes: StudioNode[];
  edges: Edge[];
  assets: Asset[];
  runStates: Record<string, string>;
  connectionTargetId: string | null;
  getInputs: (node: StudioNode) => Inputs;
  groupImages: (node: StudioNode) => StudioNode[];
};

function shallowEqual(a: object, b: object) {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(Reflect.get(a, key), Reflect.get(b, key)))
  );
}

/** Keep derived data stable across position/selection/measurement updates.
 * The cache is per mounted canvas and retains only the current graph.
 */
export function createCanvasRenderer() {
  let previous: Options | undefined;
  let rendered = new Map<string, StudioNode>();
  let sourceNodes = new Map<string, StudioNode>();
  let result: StudioNode[] = [];
  return (options: Options) => {
    const { nodes, edges, assets, runStates, connectionTargetId } = options;
    if (
      previous &&
      nodes === previous.nodes &&
      edges === previous.edges &&
      assets === previous.assets &&
      runStates === previous.runStates &&
      connectionTargetId === previous.connectionTargetId
    )
      return result;
    const graphChanged =
      !previous ||
      edges !== previous.edges ||
      assets !== previous.assets ||
      runStates !== previous.runStates ||
      nodes.length !== sourceNodes.size ||
      nodes.some((node) => {
        const old = sourceNodes.get(node.id);
        return !old || old.data !== node.data || old.parentId !== node.parentId;
      });
    const showActions = nodes.filter((node) => node.selected).length <= 1;
    const assetsById = graphChanged
      ? new Map(assets.map((asset) => [asset.id, asset]))
      : null;
    const runningTargets = new Set(
      graphChanged
        ? edges
            .filter((edge) => runStates[edge.source] === "running")
            .map((edge) => edge.target)
        : [],
    );
    const next = new Map<string, StudioNode>();
    for (const node of nodes) {
      const old = rendered.get(node.id);
      let data: CanvasNodeData;
      if (graphChanged || !old) {
        const inputs = options.getInputs(node);
        let previews: Preview[] = inputs.imageNodes.map((ref) => ({
          id: ref.id,
          url: ref.data.url,
          label: ref.data.label,
          assetId: ref.data.assetId,
          width: ref.data.width,
          height: ref.data.height,
        }));
        const oldPreviews = old?.data.inputPreviews as Preview[] | undefined;
        if (
          oldPreviews &&
          previews.length === oldPreviews.length &&
          previews.every((preview, index) =>
            shallowEqual(preview, oldPreviews[index]),
          )
        )
          previews = oldPreviews;
        data = {
          ...node.data,
          ...(node.data.assetId && (assetsById?.get(node.data.assetId)?.deletedAt || assetsById?.get(node.data.assetId)?.archivedAt) ? {url: undefined, unavailable: true} : {}),
          legacyPreview: isLegacyCanvasPreview(
            node.data,
            assetsById?.get(node.data.assetId || ""),
          ),
          producerRunning:
            node.data.kind === "result" && runningTargets.has(node.id),
          showActions,
          waitingForInput: inputs.pendingSources.length > 0,
          inputPreviews: previews,
          inputPortCounts: JSON.stringify(Object.fromEntries(Object.entries(inputs.resolved?.ports || {}).map(([key, cards]) => [key, cards.length]))),
          inputPortIds: JSON.stringify(Object.fromEntries(Object.entries(inputs.resolved?.ports || {}).map(([key, cards]) => [key, cards.map(n => n.id)]))),
          inputPortLabels: JSON.stringify(Object.fromEntries(Object.entries(inputs.resolved?.ports || {}).map(([key, cards]) => [key, cards.map(n => n.data.label).join('、')]))),
          ...(node.data.kind === "group"
            ? { imageCount: options.groupImages(node).length }
            : {}),
        };
        if (old && shallowEqual(data, old.data)) data = old.data;
      } else {
        data =
          old.data.showActions === showActions
            ? old.data
            : { ...old.data, showActions };
      }
      let style = node.style;
      if (node.data.kind === "group") {
        style = {
          ...style,
          background: "transparent",
          border: "none",
          padding: 0,
        };
        if (old?.style && shallowEqual(style, old.style)) style = old.style;
      }
      const candidate: StudioNode = {
        ...node,
        className:
          `${node.className || ""}${connectionTargetId === node.id ? " canvas-connection-target" : ""}`.trim(),
        data,
        ...(style ? { style } : {}),
      };
      next.set(node.id, old && shallowEqual(candidate, old) ? old : candidate);
    }
    // Parent-first ordering in linear time, including imported out-of-order groups.
    const ordered: StudioNode[] = [];
    const visited = new Set<string>();
    const visit = (node: StudioNode) => {
      if (visited.has(node.id)) return;
      visited.add(node.id);
      const parent = node.parentId ? next.get(node.parentId) : undefined;
      if (parent) visit(parent);
      ordered.push(node);
    };
    next.forEach(visit);
    if (
      result.length !== ordered.length ||
      ordered.some((node, index) => result[index] !== node)
    )
      result = ordered;
    previous = options;
    rendered = next;
    sourceNodes = new Map(nodes.map((node) => [node.id, node]));
    return result;
  };
}

/** Graph edits are immutable; sharing snapshots avoids copying embedded images. */
export function canvasSnapshot(nodes: StudioNode[], edges: Edge[]) {
  return { nodes, edges };
}
