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
  categoryId?: string,
): StudioState {
  const key = organizationKey(kind),
    groups = state[key] || [],
    trimmed = name.trim().slice(0, 120);
  if (!trimmed) throw new Error("请输入名称。");
  if (parentId && !state.assetFolders?.some((f) => f.id === parentId))
    throw new Error("父文件夹不存在。");
  const previous = state.assetFolders?.find((f) => f.id === id);
  const folderCategory = parentId
    ? assetFolderCategoryId(state, parentId)
    : categoryId === undefined
      ? previous?.categoryId
      : categoryId || undefined;
  if (
    folderCategory &&
    !state.assetCategories?.some((c) => c.id === folderCategory)
  )
    throw new Error("分类不存在。");
  if (
    groups.some(
      (g) =>
        g.id !== id &&
        g.name === trimmed &&
        (kind === "category" ||
          (("parentId" in g ? g.parentId : undefined) === parentId &&
            (parentId ||
              ("categoryId" in g ? g.categoryId : undefined) ===
                folderCategory))),
    )
  )
    throw new Error("同一位置已有这个名称。");
  if (kind === "folder" && parentId && folderContains(state, id, parentId))
    throw new Error("文件夹不能放进自身或子文件夹。");
  const group = {
    id,
    name: trimmed,
    ...(kind === "folder" && parentId ? { parentId } : {}),
    ...(kind === "folder" && folderCategory
      ? { categoryId: folderCategory }
      : {}),
  };
  const next: StudioState = {
    ...state,
    [key]: groups.some((g) => g.id === id)
      ? groups.map((g) => (g.id === id ? group : g))
      : [...groups, group],
  };
  if (
    kind === "folder" &&
    (categoryId !== undefined || parentId !== previous?.parentId)
  ) {
    next.assetFolders = next.assetFolders?.map((f) =>
      folderContains(next, id, f.id) ? { ...f, categoryId: folderCategory } : f,
    );
    next.sharedAssets = next.sharedAssets?.map((a) =>
      folderContains(next, id, a.folderId)
        ? { ...a, categoryId: folderCategory }
        : a,
    );
  }
  return next;
}
export function assetFolderCategoryId(
  state: StudioState,
  id?: string,
): string | undefined {
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = state.assetFolders?.find((f) => f.id === id);
    if (!folder) break;
    if (
      folder.categoryId &&
      state.assetCategories?.some((c) => c.id === folder.categoryId)
    )
      return folder.categoryId;
    id = folder.parentId;
  }
  return undefined;
}
export function assetCategoryId(
  state: StudioState,
  asset: SharedAsset,
): string | undefined {
  return (
    assetFolderCategoryId(state, asset.folderId) ||
    (state.assetCategories?.some((c) => c.id === asset.categoryId)
      ? asset.categoryId
      : undefined)
  );
}
export function matchesAssetCategory(
  state: StudioState,
  asset: SharedAsset,
  category: string,
): boolean {
  const id = assetCategoryId(state, asset);
  return !category || (category === "__none" ? !id : id === category);
}
export function matchesAssetQuery(
  state: StudioState,
  asset: SharedAsset,
  query: string,
): boolean {
  const haystack = [
    asset.name,
    assetFolderPath(state, asset.folderId),
    state.assetCategories?.find((c) => c.id === assetCategoryId(state, asset))
      ?.name || "未分类",
    ...(asset.tags || []),
  ]
    .join(" ")
    .toLocaleLowerCase();
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
export function assetQueryMatches(state: StudioState, asset: SharedAsset, query: string): string[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length || !matchesAssetQuery(state, asset, query)) return [];
  const fields: [string, string][] = [
    ['名称', asset.name],
    ['分类', state.assetCategories?.find(category => category.id === assetCategoryId(state, asset))?.name || '未分类'],
    ['文件夹', assetFolderPath(state, asset.folderId)],
    ['标签', (asset.tags || []).join('、')],
  ];
  return fields.filter(([, value]) => words.some(word => value.toLocaleLowerCase().includes(word))).map(([label, value]) => `${label}：${value}`);
}
export function assetTags(state: StudioState): string[] {
  return [
    ...new Set(
      (state.sharedAssets || [])
        .filter((a) => !a.deletedAt && !a.archivedAt)
        .flatMap((a) => a.tags || []),
    ),
  ].sort((a, b) => a.localeCompare(b, "zh-CN"));
}
export function updateAssetTags(
  state: StudioState,
  ids: string[],
  tags: string[],
  mode: "add" | "remove" = "add",
): StudioState {
  const selected = new Set(ids),
    cleaned = [
      ...new Set(tags.map((tag) => tag.trim().slice(0, 60)).filter(Boolean)),
    ];
  return {
    ...state,
    sharedAssets: state.sharedAssets?.map((a) =>
      selected.has(a.id) && !a.deletedAt
        ? {
            ...a,
            tags:
              mode === "add"
                ? [...new Set([...(a.tags || []), ...cleaned])]
                : (a.tags || []).filter((tag) => !cleaned.includes(tag)),
          }
        : a,
    ),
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
    sharedAssets: (state.sharedAssets || []).map((a) => {
      if (!selected.has(a.id) || a.deletedAt) return a;
      const updated = { ...a, ...patch };
      const category = assetFolderCategoryId(state, updated.folderId);
      if ("folderId" in patch && category) updated.categoryId = category;
      else if (
        "categoryId" in patch &&
        category &&
        category !== patch.categoryId
      )
        updated.folderId = undefined;
      return updated;
    }),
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
      assetFolders: state.assetFolders?.map((f) =>
        f.categoryId === id ? { ...f, categoryId: undefined } : f,
      ),
      sharedAssets: state.sharedAssets?.map((a) =>
        a.categoryId === id ? { ...a, categoryId: undefined } : a,
      ),
    };
  const parentId = state.assetFolders?.find((f) => f.id === id)?.parentId;
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.linkedAssetFolderIds?.includes(id)
        ? {
            ...p,
            linkedAssetFolderIds: p.linkedAssetFolderIds.filter(
              (folderId) => folderId !== id,
            ),
          }
        : p,
    ),
    assetFolders: state.assetFolders
      ?.filter((f) => f.id !== id)
      .map((f) => (f.parentId === id ? { ...f, parentId } : f)),
    sharedAssets: state.sharedAssets?.map((a) =>
      a.folderId === id ? { ...a, folderId: parentId } : a,
    ),
  };
}
