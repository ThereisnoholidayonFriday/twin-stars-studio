import type { Asset, Project, SharedAsset, StudioState } from "./types";
import {
  isActiveItem,
  lifecyclePatch,
  type LifecycleAction,
} from "./lifecycle";
import { now, uid } from "./utils";
import { assetFolderPath, folderContains, organizeAssets, updateAssetTags } from "./assetOrganization";
import { assetFamilyKey, assetFingerprint, currentFolderAssets, folderReference, type AssetFolderReference } from './assetFolderVersions';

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
    folderSource: asset.folderSource ? structuredClone(asset.folderSource) : undefined,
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
  const copy = { ...standaloneAsset(asset), sharedAssetId: asset.id };
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId
        ? { ...p, assets: [...p.assets, copy], updatedAt: now() }
        : p,
    ),
  };
}

/** Calls keep the pinned membership. Updating is a separate, explicit operation. */
export function reuseAssetFolder(
  state: StudioState,
  folderId: string,
  projectId: string,
): StudioState {
  const folder = state.assetFolders?.find((f) => f.id === folderId);
  const project = state.projects.find(
    (p) => p.id === projectId && isActiveItem(p),
  );
  if (!project || (!folder && !folderReference(project, folderId)))
    throw new Error("请选择有效的资产文件夹和使用中的项目。");
  const reference = folderReference(project, folderId);
  if (!reference) return captureAssetFolder(state, folderId, projectId, false);
  const unavailable = reference.members.filter(member => !project.assets.some(asset => asset.id === member.projectAssetId && isActiveItem(asset)));
  if (unavailable.length) throw new Error(`固定版本中 ${unavailable.length} 张项目副本不可用：${unavailable.map(member => member.name).join('、')}。请在项目素材恢复副本，或查看差异后采用文件夹新版。`);
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId
        ? {
            ...p,
            linkedAssetFolderIds: [
              ...new Set([...(p.linkedAssetFolderIds || []), folderId]),
            ],
            updatedAt: now(),
          }
        : p,
    ),
  };
}

function captureAssetFolder(state: StudioState, folderId: string, projectId: string, update: boolean): StudioState {
  const project = state.projects.find(item => item.id === projectId && isActiveItem(item));
  if (!project || !state.assetFolders?.some(folder => folder.id === folderId)) throw new Error('请选择有效的资产文件夹和使用中的项目。');
  let assets = currentFolderAssets(state, folderId);
  // Freeze legacy links from their existing copies; newly added sources must not slip in.
  const legacy = !update && project.linkedAssetFolderIds?.includes(folderId);
  if (legacy) {
    const imported = new Map<string, SharedAsset>();
    for (const asset of state.sharedAssets || []) {
      if (!folderContains(state, folderId, asset.folderId) || !project.assets.some(copy => copy.sharedAssetId === asset.id && isActiveItem(copy))) continue;
      const key = assetFamilyKey(state, asset), previous = imported.get(key);
      if (!previous || asset.version > previous.version || (asset.version === previous.version && asset.createdAt > previous.createdAt)) imported.set(key, asset);
    }
    assets = [...imported.values()];
    if (!assets.length) throw new Error('旧关联没有可用的项目副本，请先查看文件夹变更并明确采用当前版本。');
  }
  if (!assets.length) throw new Error('此文件夹暂无使用中的资产。');
  const copies: Asset[] = [];
  const reference: AssetFolderReference = { id: uid('folder-version'), folderId, folderName: assetFolderPath(state, folderId), createdAt: new Date().toISOString(), members: [] };
  for (const asset of assets) {
    const fingerprint = assetFingerprint(asset);
    const priorMember = project.assetFolderReferences?.flatMap(ref => ref.members).find(member => member.sharedAssetId === asset.id && member.fingerprint === fingerprint && project.assets.some(copy => copy.id === member.projectAssetId && isActiveItem(copy)));
    const existing = priorMember ? project.assets.find(copy => copy.id === priorMember.projectAssetId) : project.assets.find(copy => copy.sharedAssetId === asset.id && isActiveItem(copy) && (legacy || copy.url === asset.url));
    const copy = existing || { ...standaloneAsset(asset), sharedAssetId: asset.id };
    if (!existing) copies.push(copy);
    reference.members.push({ key: assetFamilyKey(state, asset), sharedAssetId: asset.id, projectAssetId: copy.id, version: asset.version, name: asset.name, fingerprint });
  }
  return { ...state, projects: state.projects.map(item => item.id === projectId ? { ...item, assets: [...item.assets, ...copies], linkedAssetFolderIds: [...new Set([...(item.linkedAssetFolderIds || []), folderId])], assetFolderReferences: [...(item.assetFolderReferences || []), reference], updatedAt: now() } : item) };
}

/** Preserve every prior snapshot and image; only future calls use this explicit update. */
export function updateAssetFolder(state: StudioState, folderId: string, projectId: string): StudioState {
  return captureAssetFolder(state, folderId, projectId, true);
}

export type AssetCollectionDestination = { folderId?: string; categoryId?: string; tags?: string[] };
export function collectAssets(state: StudioState, projectId: string, assetIds: string[], destination: AssetCollectionDestination): StudioState {
  const ids = [...new Set(assetIds)];
  if (!ids.length) throw new Error('请先选择要收藏的项目图片。');
  // Validate the destination before collecting anything.
  organizeAssets(state, [], destination);
  let next = state;
  for (const id of ids) next = collectAsset(next, projectId, id);
  const collected = (next.sharedAssets || []).filter(asset => asset.sourceProjectId === projectId && ids.includes(asset.sourceAssetId || '')).map(asset => asset.id);
  next = organizeAssets(next, collected, { folderId: destination.folderId, categoryId: destination.categoryId });
  return updateAssetTags(next, collected, destination.tags || []);
}

/** Unlinking never deletes copies already used by the project. */
export function unlinkAssetFolder(
  state: StudioState,
  folderId: string,
  projectId: string,
): StudioState {
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId && isActiveItem(p)
        ? {
            ...p,
            linkedAssetFolderIds: p.linkedAssetFolderIds?.filter(
              (id) => id !== folderId,
            ),
            updatedAt: now(),
          }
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

export function renameSharedAsset(
  state: StudioState,
  id: string,
  name: string,
): StudioState {
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed) return state;
  return {
    ...state,
    sharedAssets: (state.sharedAssets || []).map((a) =>
      a.id === id && !a.deletedAt ? { ...a, name: trimmed } : a,
    ),
  };
}

export function renameProjectAsset(
  project: Project,
  id: string,
  name: string,
): Project {
  const trimmed = name.trim().slice(0, 120);
  if (
    !trimmed ||
    project.deletedAt ||
    !project.assets.some((a) => a.id === id && !a.deletedAt)
  )
    return project;
  return {
    ...project,
    updatedAt: now(),
    assets: project.assets.map((a) =>
      a.id === id ? { ...a, name: trimmed } : a,
    ),
    nodes: project.nodes.map((n) =>
      n.data.assetId === id ? { ...n, data: { ...n.data, label: trimmed } } : n,
    ),
  };
}

export function saveSharedAssetVersion(
  state: StudioState,
  sourceId: string,
  edited: Asset,
): StudioState {
  const source = state.sharedAssets?.find(
    (a) => a.id === sourceId && isActiveItem(a),
  );
  if (!source || (state.sharedAssets || []).some((a) => a.id === edited.id))
    return state;
  const version: SharedAsset = {
    ...edited,
    parentId: source.id,
    version: source.version + 1,
    folderId: source.folderId,
    categoryId: source.categoryId,
    tags: source.tags ? [...source.tags] : undefined,
    archivedAt: undefined,
    deletedAt: undefined,
    sourceProjectId: source.sourceProjectId,
    sourceProjectName: source.sourceProjectName,
    sourceAssetId: source.sourceAssetId,
    layers: edited.layers ? structuredClone(edited.layers) : undefined,
  };
  return { ...state, sharedAssets: [...(state.sharedAssets || []), version] };
}
