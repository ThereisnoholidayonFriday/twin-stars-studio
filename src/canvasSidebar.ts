import { canvasProject, patchCanvas } from './projectCanvases';
import type { Node, Edge } from "@xyflow/react";
import type {
  CanvasNodeData,
  CanvasPromptRecord,
  Project,
  StudioState,
} from "./types";
import { inferOperation } from "./canvasOperations";
import { collectAsset } from "./assetLibrary";
import { isActiveItem } from "./lifecycle";

export function hasNodeSidebar(data: CanvasNodeData) {
  return (
    ["image", "result", "prompt", "group"].includes(data.kind) ||
    ["image-collect", "image-select", "text-join"].includes(
      inferOperation(data),
    )
  );
}

export function nodePrompt(node: Node<CanvasNodeData>, project: Project) {
  // The stored asset prompt is the actual generation snapshot, not today's upstream draft.
  return (
    node.data.prompt ??
    project.assets.find((a) => a.id === node.data.assetId)?.prompt ??
    ""
  );
}

export function appendPromptRecord(
  records: CanvasPromptRecord[] = [],
  record: CanvasPromptRecord,
) {
  if (!record.text.trim()) return records;
  const last = records.at(-1);
  if (
    last?.text === record.text &&
    last.source === record.source &&
    last.nodeId === record.nodeId
  )
    return records;
  return [...records, record];
}

export function recordNodePrompt(
  nodes: Node<CanvasNodeData>[],
  nodeId: string,
  record: CanvasPromptRecord,
) {
  return nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const promptHistory = appendPromptRecord(node.data.promptHistory, record);
    return promptHistory === node.data.promptHistory
      ? node
      : { ...node, data: { ...node.data, promptHistory } };
  });
}

export function resultProducers(
  nodes: Node<CanvasNodeData>[],
  edges: Edge[],
  id: string,
) {
  const ids = new Set(
    edges.filter((e) => e.target === id).map((e) => e.source),
  );
  return nodes.filter(
    (n) => ids.has(n.id) && ["generate", "detail"].includes(n.data.kind),
  );
}

/** Collect legacy image cards atomically too: materialize their asset before collecting. */
export function collectCanvasNode(
  state: StudioState,
  projectId: string,
  nodeId: string,
  canvasId?: string,
): StudioState {
  const owner = state.projects.find((p) => p.id === projectId);
  const project = owner && canvasId ? canvasProject(owner, canvasId) : owner;
  const node = project?.nodes.find((n) => n.id === nodeId);
  if (!project || !isActiveItem(project) || !node?.data.url) return state;
  const existing = project.assets.find((a) => a.id === node.data.assetId);
  if (existing)
    return isActiveItem(existing)
      ? collectAsset(state, projectId, existing.id)
      : state;
  const asset = {
    id: crypto.randomUUID(),
    name: node.data.label,
    url: node.data.url,
    width: node.data.width || 1024,
    height: node.data.height || 1024,
    version: 1,
    status: "source" as const,
    origin: "canvas" as const,
    prompt: node.data.prompt,
    createdAt: new Date().toISOString(),
  };
  const updatedNodes = project.nodes.map(n => n.id === nodeId ? { ...n, data: { ...n.data, assetId: asset.id } } : n);
  const next = { ...state, projects: state.projects.map(p => p.id !== projectId ? p : canvasId
    ? patchCanvas(p, canvasId, { assets: [...p.assets, asset], nodes: updatedNodes })
    : { ...p, assets: [...p.assets, asset], nodes: updatedNodes }) };
  return collectAsset(next, projectId, asset.id);
}
