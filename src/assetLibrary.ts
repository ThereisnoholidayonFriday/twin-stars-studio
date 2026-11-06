import type { Asset, Project, SharedAsset, StudioState } from "./types";
import {
  isActiveItem,
  lifecyclePatch,
  type LifecycleAction,
} from "./lifecycle";
import { now, uid } from "./utils";

// Copies retain image content, but never project-specific version/reference links.
export function standaloneAsset(asset: Asset): Asset {
  return {
    id: uid("asset"),
    name: asset.name,
    url: asset.url,
    width: asset.width,
    height: asset.height,
    version: 1,
    status: "source",
    origin: "import",
    prompt: asset.prompt,
    layers: asset.layers ? structuredClone(asset.layers) : undefined,
    createdAt: now(),
  };
}

export function collectAsset(
  state: StudioState,
  projectId: string,
  assetId: string,
): StudioState {
  const project = state.projects.find(
    (p) => p.id === projectId && isActiveItem(p),
  );
  const asset = project?.assets.find(
    (a) => a.id === assetId && isActiveItem(a),
  );
  if (!project || !asset) throw new Error("素材已不可用，请先恢复项目和素材。");
  const entries = state.sharedAssets || [];
  const existing = entries.find(
    (a) => a.sourceProjectId === projectId && a.sourceAssetId === assetId,
  );
  return {
    ...state,
    sharedAssets: existing
      ? entries.map((a) =>
          a.id === existing.id ? { ...a, ...lifecyclePatch("restore") } : a,
        )
      : [
          ...entries,
          {
            ...standaloneAsset(asset),
            sourceProjectId: projectId,
            sourceProjectName: project.name,
            sourceAssetId: assetId,
          },
        ],
  };
}

export function reuseAsset(
  state: StudioState,
  assetId: string,
  projectId: string,
): StudioState {
  const asset = state.sharedAssets?.find(
    (a) => a.id === assetId && isActiveItem(a),
  );
  const project = state.projects.find(
    (p) => p.id === projectId && isActiveItem(p),
  );
  if (!asset || !project) throw new Error("请选择使用中的资产和目标项目。");
  const copy = standaloneAsset(asset);
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId
        ? { ...p, assets: [...p.assets, copy], updatedAt: now() }
        : p,
    ),
  };
}

export function manageSharedAsset(
  state: StudioState,
  id: string,
  action: LifecycleAction,
): StudioState {
  const assets = state.sharedAssets || [];
  const asset = assets.find((a) => a.id === id);
  if (!asset) return state;
  if (action === "purge" && !asset.deletedAt)
    throw new Error("请先将资产移入回收站。");
  return {
    ...state,
    sharedAssets:
      action === "purge"
        ? assets.filter((a) => a.id !== id)
        : assets.map((a) =>
            a.id === id ? { ...a, ...lifecyclePatch(action) } : a,
          ),
  };
}

export function addSharedAssets(
  state: StudioState,
  assets: SharedAsset[],
): StudioState {
  return { ...state, sharedAssets: [...(state.sharedAssets || []), ...assets] };
}

export function renameSharedAsset(state: StudioState, id: string, name: string): StudioState {
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed) return state;
  return { ...state, sharedAssets: (state.sharedAssets || []).map(a =>
    a.id === id && !a.deletedAt ? { ...a, name: trimmed } : a) };
}

export function renameProjectAsset(project: Project, id: string, name: string): Project {
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed || project.deletedAt || !project.assets.some(a => a.id === id && !a.deletedAt)) return project;
  return { ...project, updatedAt: now(),
    assets: project.assets.map(a => a.id === id ? { ...a, name: trimmed } : a),
    nodes: project.nodes.map(n => n.data.assetId === id ? { ...n, data: { ...n.data, label: trimmed } } : n),
  };
}

export function saveSharedAssetVersion(state: StudioState, sourceId: string, edited: Asset): StudioState {
  const source = state.sharedAssets?.find(a => a.id === sourceId && isActiveItem(a));
  if (!source || (state.sharedAssets || []).some(a => a.id === edited.id)) return state;
  const version: SharedAsset = { ...edited, parentId: source.id, version: source.version + 1,
    folderId: source.folderId, categoryId: source.categoryId,
    archivedAt: undefined, deletedAt: undefined,
    sourceProjectId: source.sourceProjectId, sourceProjectName: source.sourceProjectName,
    sourceAssetId: source.sourceAssetId, layers: edited.layers ? structuredClone(edited.layers) : undefined };
  return { ...state, sharedAssets: [...(state.sharedAssets || []), version] };
}
