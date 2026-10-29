import type { Node, Edge } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
type CanvasNode = Node<CanvasNodeData>;

export const isUtilityOperation = (id: string) =>
  ["image-collect", "image-select", "text-join"].includes(id);

export async function executeCanvasWorkflow(
  order: string[],
  execute: (id: string) => Promise<boolean>,
  stopped: () => boolean,
  progress: (completed: number) => void,
) {
  let completed = 0;
  for (const id of order) {
    if (stopped()) return { completed, status: "stopped" as const };
    const ok = await execute(id);
    if (stopped()) return { completed, status: "stopped" as const };
    if (!ok) return { completed, status: "blocked" as const };
    progress(++completed);
  }
  return { completed, status: "complete" as const };
}

/** Build a finite execution order, including upstream dependencies and group contents. */
export function planCanvasWorkflow(
  nodes: CanvasNode[],
  edges: Edge[],
  selected: string[] = [],
) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, string[]>();
  const add = (from: string, to: string) => {
    if (byId.has(from) && byId.has(to))
      incoming.set(to, [...(incoming.get(to) || []), from]);
  };
  for (const edge of edges) add(edge.source, edge.target);
  for (const node of nodes) {
    if (node.parentId && byId.get(node.parentId)?.data.kind === "group")
      add(node.id, node.parentId);
  }
  const roots = selected.length
    ? selected
    : nodes
        .filter((node) => ["generate", "detail"].includes(node.data.kind))
        .map((node) => node.id);
  const visiting = new Set<string>(),
    visited = new Set<string>(),
    order: string[] = [];
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error("连线存在循环，请断开循环后运行。");
    if (visited.has(id) || !byId.has(id)) return;
    visiting.add(id);
    // Image/text result cards are explicit snapshots; their producer need not be rerun.
    if (["generate", "detail", "group"].includes(byId.get(id)!.data.kind)) {
      for (const source of incoming.get(id) || []) visit(source);
    }
    visiting.delete(id);
    visited.add(id);
    if (["generate", "detail"].includes(byId.get(id)!.data.kind))
      order.push(id);
  };
  roots.forEach(visit);
  return order;
}

export function joinCanvasText(
  texts: (string | undefined)[],
  ownText: string,
  params: Record<string, unknown>,
) {
  let parts = [...texts, ownText]
    .map((text) => text?.trim() || "")
    .filter(Boolean);
  if (params.deduplicate !== false) parts = [...new Set(parts)];
  const separator =
    params.separator === "comma"
      ? "，"
      : params.separator === "paragraph"
        ? "\n\n"
        : "\n";
  return parts.join(separator);
}

/** Stable identity is used rather than index so reordered inputs never silently switch the choice. */
export function selectCanvasImages<T extends { id: string }>(
  operation: string,
  images: T[],
  selectedId?: string,
) {
  if (operation !== "image-select") return images;
  if (!selectedId) return images.slice(0, 1);
  const selected = images.find((image) => image.id === selectedId);
  if (!selected) throw new Error("所选图片已不在输入中，请重新选择。");
  return [selected];
}
