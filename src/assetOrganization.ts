import type { StudioState, SharedAsset } from "./types";
import { uid } from "./utils";

export type OrganizationKind = "folder" | "category";
export const organizationKey = (kind: OrganizationKind) =>
  kind === "folder" ? "assetFolders" : "assetCategories";
export function saveAssetGroup(
  state: StudioState,
  kind: OrganizationKind,
  name: string,
  id = uid(kind),
  parentId?: string,
): StudioState {
  const key = organizationKey(kind),
    groups = state[key] || [],
    trimmed = name.trim().slice(0, 120);
  if (!trimmed) throw new Error("请输入名称。");
  if (parentId && !state.assetFolders?.some((f) => f.id === parentId))
    throw new Error("父文件夹不存在。");
  if (
    groups.some(
      (g) =>
        g.id !== id &&
        g.name === trimmed &&
        (kind === "category" ||
          ("parentId" in g ? g.parentId : undefined) === parentId),
    )
  )
    throw new Error("同一位置已有这个名称。");
  if (kind === "folder" && parentId && folderContains(state, id, parentId))
    throw new Error("文件夹不能放进自身或子文件夹。");
  const group = {
    id,
    name: trimmed,
    ...(kind === "folder" && parentId ? { parentId } : {}),
  };
  return {
    ...state,
    [key]: groups.some((g) => g.id === id)
      ? groups.map((g) => (g.id === id ? group : g))
      : [...groups, group],
  };
}
export function folderContains(
  state: StudioState,
  parent: string,
  candidate?: string,
): boolean {
  const seen = new Set<string>();
  while (candidate && !seen.has(candidate)) {
    if (candidate === parent) return true;
    seen.add(candidate);
    candidate = state.assetFolders?.find((f) => f.id === candidate)?.parentId;
  }
  return false;
}
export function assetFolderPath(state: StudioState, id?: string): string {
  const names: string[] = [],
    seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const f = state.assetFolders?.find((f) => f.id === id);
    if (!f) break;
    names.unshift(f.name);
    id = f.parentId;
  }
  return names.join(" / ") || "未分文件夹";
}
export function organizeAssets(
  state: StudioState,
  ids: string[],
  patch: Pick<SharedAsset, "folderId" | "categoryId">,
): StudioState {
  if (
    patch.folderId &&
    !state.assetFolders?.some((f) => f.id === patch.folderId)
  )
    throw new Error("文件夹不存在。");
  if (
    patch.categoryId &&
    !state.assetCategories?.some((c) => c.id === patch.categoryId)
  )
    throw new Error("分类不存在。");
  const selected = new Set(ids);
  return {
    ...state,
    sharedAssets: (state.sharedAssets || []).map((a) =>
      selected.has(a.id) && !a.deletedAt ? { ...a, ...patch } : a,
    ),
  };
}
// Removing organization never removes an image; children and images return to the parent.
export function removeAssetGroup(
  state: StudioState,
  kind: OrganizationKind,
  id: string,
): StudioState {
  if (kind === "category")
    return {
      ...state,
      assetCategories: state.assetCategories?.filter((c) => c.id !== id),
      sharedAssets: state.sharedAssets?.map((a) =>
        a.categoryId === id ? { ...a, categoryId: undefined } : a,
      ),
    };
  const parentId = state.assetFolders?.find((f) => f.id === id)?.parentId;
  return {
    ...state,
    assetFolders: state.assetFolders
      ?.filter((f) => f.id !== id)
      .map((f) => (f.parentId === id ? { ...f, parentId } : f)),
    sharedAssets: state.sharedAssets?.map((a) =>
      a.folderId === id ? { ...a, folderId: parentId } : a,
    ),
  };
}
