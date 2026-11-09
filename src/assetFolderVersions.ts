import type { Asset, Project, SharedAsset, StudioState } from './types';
import { folderContains } from './assetOrganization';
import { isActiveItem } from './lifecycle';

export type AssetFolderReference = {
  id: string;
  folderId: string;
  folderName: string;
  createdAt: string;
  members: {
    key: string;
    sharedAssetId: string;
    projectAssetId: string;
    version: number;
    name: string;
    fingerprint: string;
  }[];
};

export function validAssetFolderReferences(value: unknown): AssetFolderReference[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return [];
  const text = (item: unknown, max = 512): item is string => typeof item === 'string' && item.length > 0 && item.length <= max;
  return value.slice(0, 1000).filter((ref): ref is AssetFolderReference => ref && text(ref.id) && text(ref.folderId) && text(ref.folderName, 2048) && text(ref.createdAt) && Number.isFinite(Date.parse(ref.createdAt)) && Array.isArray(ref.members) && ref.members.length <= 10000 && ref.members.every((member: AssetFolderReference['members'][number]) => member && text(member.key) && text(member.sharedAssetId) && text(member.projectAssetId) && text(member.name, 2048) && text(member.fingerprint) && Number.isInteger(member.version) && member.version > 0));
}

const fingerprints = new WeakMap<Asset, { url: string; width: number; height: number; version: number; layers: Asset['layers']; value: string }>();
// Local change detection, not a security hash. Never persist full image data in metadata.
export function assetFingerprint(asset: Asset): string {
  const cached = fingerprints.get(asset);
  if (cached && cached.url === asset.url && cached.width === asset.width && cached.height === asset.height && cached.version === asset.version && cached.layers === asset.layers) return cached.value;
  const text = `${asset.url}\n${asset.width}x${asset.height}\n${asset.version}\n${JSON.stringify(asset.layers || [])}`;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  const value = `${text.length}-${(hash >>> 0).toString(16)}`;
  fingerprints.set(asset, { url: asset.url, width: asset.width, height: asset.height, version: asset.version, layers: asset.layers, value });
  return value;
}

export function assetFamilyKey(state: StudioState, asset: SharedAsset): string {
  const seen = new Set<string>();
  let current = asset;
  while (current.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = state.sharedAssets?.find(item => item.id === current.parentId);
    if (!parent) break;
    current = parent;
  }
  return current.id;
}

/** Folder heads include the newest active version of each image, not all historical versions. */
export function currentFolderAssets(state: StudioState, folderId: string): SharedAsset[] {
  const heads = new Map<string, SharedAsset>();
  for (const asset of state.sharedAssets || []) {
    if (!isActiveItem(asset) || !folderContains(state, folderId, asset.folderId)) continue;
    const key = assetFamilyKey(state, asset), previous = heads.get(key);
    if (!previous || asset.version > previous.version || (asset.version === previous.version && asset.createdAt > previous.createdAt)) heads.set(key, asset);
  }
  return [...heads.values()];
}

export function folderReference(project: Project, folderId: string): AssetFolderReference | undefined {
  return project.assetFolderReferences?.filter(ref => ref.folderId === folderId).at(-1);
}

export function folderReferenceAssets(project: Project, folderId: string) {
  const reference = folderReference(project, folderId);
  const ids = new Set(reference?.members.map(member => member.projectAssetId));
  return project.assets.filter(asset => ids.has(asset.id) && isActiveItem(asset));
}

export function folderReferenceImpact(state: StudioState, project: Project, folderId: string) {
  const reference = folderReference(project, folderId);
  const latest = currentFolderAssets(state, folderId);
  const existing = new Map(reference?.members.map(member => [member.key, member]));
  const latestKeys = new Set(latest.map(asset => assetFamilyKey(state, asset)));
  const added = latest.filter(asset => !existing.has(assetFamilyKey(state, asset)));
  const updated = latest.filter(asset => {
    const before = existing.get(assetFamilyKey(state, asset));
    return before && (before.sharedAssetId !== asset.id || before.fingerprint !== assetFingerprint(asset));
  });
  const removed = reference?.members.filter(member => !latestKeys.has(member.key)) || [];
  const unavailable = reference?.members.filter(member => !project.assets.some(asset => asset.id === member.projectAssetId && isActiveItem(asset))) || [];
  return { reference, latest, added, updated, removed, unavailable, changed: added.length + updated.length + removed.length > 0 };
}
