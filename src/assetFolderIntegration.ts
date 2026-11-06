import type { StudioState, Project } from "./types";
import { reuseAssetFolder } from "./assetLibrary";
import { folderContains } from "./assetOrganization";
import {
  canvasProject,
  normalizeProject,
  patchCanvas,
} from "./projectCanvases";
import { isActiveItem } from "./lifecycle";
import { rootConversationId } from "./projectConversations";
import { uid } from "./utils";

export type AssetFolderTarget = {
  projectId: string;
  mode: "canvas" | "workbench";
  canvasId?: string;
  conversationId?: string;
};

type StudioNode = Project["nodes"][number];
function positiveSize(...values: unknown[]) {
  return Math.max(
    0,
    ...values.map((value) =>
      typeof value === "number" ||
      (typeof value === "string" && /^\d+(?:\.\d+)?(?:px)?$/.test(value))
        ? parseFloat(String(value)) || 0
        : 0,
    ),
  );
}
function dimensions(node: StudioNode) {
  const isGroup = node.data.kind === "group";
  const width =
    positiveSize(
      node.width,
      node.measured?.width,
      node.style?.width,
      isGroup && node.data.collapsed ? node.data.expandedWidth : 0,
    ) || (isGroup ? 650 : 420);
  const height =
    positiveSize(
      node.height,
      node.measured?.height,
      node.style?.height,
      isGroup && node.data.collapsed ? node.data.expandedHeight : 0,
    ) ||
    (isGroup
      ? 480
      : Math.max(
          240,
          (width * (Number(node.data.height) || 1024)) /
            (Number(node.data.width) || 1024) +
            80,
        ));
  return { width, height };
}
function unoccupiedOrigin(
  nodes: StudioNode[],
  start: { x: number; y: number },
  width: number,
  height: number,
) {
  const position = { ...start };
  const obstacles = nodes
    .filter((node) => !node.parentId && !node.hidden)
    .map((node) => ({ ...node.position, ...dimensions(node) }));
  // Move monotonically to the right of every intersecting object, so a second folder
  // never covers the first even when both are inserted into the same viewport.
  for (let attempt = 0; attempt <= obstacles.length; attempt++) {
    const overlaps = obstacles.filter(
      (box) =>
        position.x < box.x + box.width + 40 &&
        position.x + width + 40 > box.x &&
        position.y < box.y + box.height + 40 &&
        position.y + height + 40 > box.y,
    );
    if (!overlaps.length) break;
    position.x = Math.max(...overlaps.map((box) => box.x + box.width + 60));
  }
  return position;
}

/** Reuse whole folders in the intended session without duplicating imported images or nodes. */
export function callAssetFolder(
  state: StudioState,
  folderId: string,
  target: AssetFolderTarget,
) {
  if (target.mode === "workbench" && target.conversationId) {
    const owner = state.projects.find(
      (p) => p.id === target.projectId && isActiveItem(p),
    );
    const normalized = owner && normalizeProject(owner);
    const available =
      normalized &&
      (target.conversationId === rootConversationId(normalized)
        ? normalized.kind !== "canvas" &&
          isActiveItem(normalized.rootConversationState || {})
        : normalized.conversations?.some(
            (chat) => chat.id === target.conversationId && isActiveItem(chat),
          ));
    if (!available)
      throw new Error("目标对话已不可用，请先恢复或重新选择对话。");
  }
  if (target.mode === "canvas" && target.canvasId) {
    const owner = state.projects.find(
      (p) => p.id === target.projectId && isActiveItem(p),
    );
    if (
      !owner ||
      !normalizeProject(owner).canvases?.some(
        (canvas) => canvas.id === target.canvasId && isActiveItem(canvas),
      )
    )
      throw new Error("目标画布已不可用，请先恢复或重新选择画布。");
  }
  const next = reuseAssetFolder(state, folderId, target.projectId);
  const project = next.projects.find((p) => p.id === target.projectId)!;
  const sourceIds = new Set(
    (state.sharedAssets || [])
      .filter(
        (a) => isActiveItem(a) && folderContains(state, folderId, a.folderId),
      )
      .map((a) => a.id),
  );
  const assets = project.assets.filter(
    (a) => isActiveItem(a) && a.sharedAssetId && sourceIds.has(a.sharedAssetId),
  );
  if (target.mode === "workbench") return { state: next, assets };
  const canvas = canvasProject(project, target.canvasId);
  if (!canvas.activeCanvasId) throw new Error("请先恢复或新建目标画布。");
  const existing = new Set(canvas.nodes.map((node) => node.data.assetId));
  const missing = assets.filter((a) => !existing.has(a.id));
  const groupId = `asset-folder-${folderId}`;
  const group = canvas.nodes.find((n) => n.id === groupId);
  const members = canvas.nodes.filter((n) => n.parentId === groupId);
  if (!missing.length && !group) return { state: next, assets };
  const added: Project["nodes"] = missing.map((asset) => ({
    id: uid("folder-image"),
    type: "studio",
    parentId: groupId,
    position: { x: 0, y: 0 },
    data: {
      kind: "image",
      label: asset.name,
      assetId: asset.id,
      url: asset.url,
      width: asset.width,
      height: asset.height,
    },
  }));
  const children = [...members, ...added];
  const columns = Math.min(4, Math.max(1, children.length));
  const columnWidths = Array.from({ length: columns }, () => 0);
  const rowHeights = Array.from(
    { length: Math.ceil(children.length / columns) },
    () => 0,
  );
  children.forEach((node, index) => {
    const size = dimensions(node);
    columnWidths[index % columns] = Math.max(
      columnWidths[index % columns],
      size.width,
    );
    rowHeights[Math.floor(index / columns)] = Math.max(
      rowHeights[Math.floor(index / columns)],
      size.height,
    );
  });
  // Reflow all members when filling a removed slot or adding assets. Keep each node's
  // dimensions and style; fixed-width indexing would stack later nodes on holes.
  const laidOut = children.map((node, index) => ({
    ...node,
    hidden: false,
    selected: false,
    position: missing.length
      ? {
          x:
            20 +
            columnWidths
              .slice(0, index % columns)
              .reduce((sum, size) => sum + size + 40, 0),
          y:
            50 +
            rowHeights
              .slice(0, Math.floor(index / columns))
              .reduce((sum, size) => sum + size + 30, 0),
        }
      : node.position,
  }));
  const width = Math.max(
    480,
    ...laidOut.map((node) => node.position.x + dimensions(node).width + 20),
  );
  const height = Math.max(
    360,
    ...laidOut.map((node) => node.position.y + dimensions(node).height + 20),
  );
  const nodes: Project["nodes"] = canvas.nodes.map((n) => ({
    ...n,
    selected: false,
  }));
  if (group) {
    const index = nodes.findIndex((n) => n.id === groupId);
    nodes[index] = {
      ...group,
      selected: true,
      hidden: false,
      position: group.parentId
        ? group.position
        : unoccupiedOrigin(
            nodes.filter((node) => node.id !== groupId),
            group.position,
            width,
            height,
          ),
      style: { ...group.style, width, height },
      data: {
        ...group.data,
        collapsed: false,
        expandedWidth: width,
        expandedHeight: height,
      },
    };
  } else {
    const view = canvas.viewport || { x: 0, y: 0, zoom: 1 };
    nodes.push({
      id: groupId,
      type: "studio",
      selected: true,
      position: unoccupiedOrigin(
        nodes,
        {
          x: (80 - view.x) / (view.zoom || 1),
          y: (80 - view.y) / (view.zoom || 1),
        },
        width,
        height,
      ),
      style: { width, height },
      data: {
        kind: "group",
        label:
          state.assetFolders?.find((f) => f.id === folderId)?.name ||
          "资产文件夹",
      },
    });
  }
  laidOut.forEach((node) => {
    const index = nodes.findIndex((existing) => existing.id === node.id);
    if (index >= 0) nodes[index] = node;
    else nodes.push(node);
  });
  return {
    state: {
      ...next,
      projects: next.projects.map((p) =>
        p.id === project.id
          ? patchCanvas(p, canvas.activeCanvasId!, { nodes })
          : p,
      ),
    },
    assets,
  };
}
