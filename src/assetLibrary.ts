import type { Asset, SharedAsset, StudioState } from "./types";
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
