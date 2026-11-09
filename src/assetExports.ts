import { strToU8, zip } from "fflate";
import type { Asset, DocumentAsset, SharedAsset, StudioState } from "./types";
import { readLocalFile } from './localLibrary';
import { assetCategoryId } from "./assetOrganization";
import { cacheProjectImage, saveOriginalImage } from "./imageDownloads";
import { downloadFile } from "./utils";
import { imageDataUrlToBlob } from "./imageThumbnail";

const imageExtensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/tiff": "tif",
};
export function safeExportSegment(value: string): string {
  const name =
    value
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/^\.+|[. ]+$/g, "")
      .trim()
      .slice(0, 120) || "未命名";
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
    ? `_${name}`
    : name;
}
export async function readExportImage(
  asset: Asset,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; extension: string }> {
  signal?.throwIfAborted();
  // The desktop cache reads remote images without renderer CORS restrictions.
  const source = /^https?:/i.test(asset.url)
    ? await cacheProjectImage(asset.url, signal)
    : asset.url;
  let blob: Blob;
  if (source.startsWith("data:")) {
    // Desktop CSP allows displaying local data images, but not fetching them.
    // Decode the original bytes directly so ZIP exports preserve file contents.
    blob = imageDataUrlToBlob(source);
  } else {
    const response = await fetch(source, {
      credentials: "omit",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`无法读取「${asset.name}」的原图。`);
    blob = await response.blob();
  }
  const extension = imageExtensions[blob.type.split(";")[0]];
  signal?.throwIfAborted();
  if (!extension) throw new Error(`「${asset.name}」未返回支持的图片文件。`);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), extension };
}
function exportFolderSegments(state: StudioState, id?: string): string[] {
  const segments: string[] = [],
    seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = state.assetFolders?.find((f) => f.id === id);
    if (!folder) break;
    segments.unshift(safeExportSegment(folder.name));
    id = folder.parentId;
  }
  return segments.length ? segments : ["未分文件夹"];
}
export async function buildAssetArchive(
  state: StudioState,
  assets: SharedAsset[],
  readImage = readExportImage,
): Promise<Uint8Array> {
  if (!assets.length) throw new Error("请先选择要导出的资产。");
  const entries: Record<string, Uint8Array> = Object.create(null);
  const usedPaths = new Set<string>();
  const manifest: {
    path: string;
    name: string;
    category: string;
    tags: string[];
  }[] = [];
  let size = 0;
  for (const asset of assets) {
    const { bytes, extension } = await readImage(asset);
    size += bytes.byteLength;
    if (size > 512 * 1024 * 1024)
      throw new Error("所选原图合计超过 512 MB，请分批导出。");
    const category =
      state.assetCategories?.find((c) => c.id === assetCategoryId(state, asset))
        ?.name || "未分类";
    const base = safeExportSegment(
      asset.name.replace(/\.(png|jpe?g|webp|gif|bmp|avif|svg|tiff?)$/i, ""),
    );
    const folder = [
      safeExportSegment(category),
      ...exportFolderSegments(state, asset.folderId),
    ].join("/");
    let path = `${folder}/${base}.${extension}`,
      index = 2;
    while (usedPaths.has(path.toLocaleLowerCase()))
      path = `${folder}/${base} (${index++}).${extension}`;
    usedPaths.add(path.toLocaleLowerCase());
    entries[path] = bytes;
    manifest.push({ path, name: asset.name, category, tags: asset.tags || [] });
  }
  entries["资产清单.json"] = strToU8(JSON.stringify(manifest, null, 2));
  return new Promise((resolve, reject) =>
    zip(entries, { level: 0 }, (error, data) =>
      error ? reject(error) : resolve(data),
    ),
  );
}
export type ExportMaterial = SharedAsset | DocumentAsset;
export type AssetExportEntry = { id: string; name: string; version?: number | string; status: 'success' | 'failed' | 'cancelled'; path?: string; error?: string; category?: string; tags?: string[]; source?: string };
export type AssetExportReport = { status: 'downloaded' | 'partial' | 'failed' | 'cancelled'; items: AssetExportEntry[] };
export type AssetExportOptions = { archive?: boolean; signal?: AbortSignal; onProgress?: (completed: number, total: number, name: string) => void };
export function unfinishedExportItems(items: ExportMaterial[], report?: AssetExportReport): ExportMaterial[] {
  const ids = new Set(report?.items.filter(item => item.status !== 'success').map(item => item.id));
  return items.filter(item => ids.has(item.id));
}
export async function readExportMaterial(item: ExportMaterial, signal?: AbortSignal) {
  if ('url' in item) return readExportImage(item, signal);
  signal?.throwIfAborted();
  const blob = item.storageKey ? await readLocalFile(item.storageKey) : null;
  if (!blob) throw new Error('原文件不在本机资料库，请从来源重新导入；不会以摘要替代。');
  signal?.throwIfAborted();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), extension: item.name.match(/\.([a-z0-9]{1,12})$/i)?.[1] || 'bin' };
}

/** Partial failures are retained in the ZIP manifest. Retrying uses only failed IDs. */
export async function buildAssetExport(state: StudioState, assets: ExportMaterial[], options: AssetExportOptions = {}, reader = readExportMaterial): Promise<{ bytes?: Uint8Array; report: AssetExportReport }> {
  if (!assets.length) throw new Error('请先选择要导出的资产。');
  const entries: Record<string, Uint8Array> = Object.create(null), used = new Set<string>();
  const items: AssetExportEntry[] = [];
  let size = 0;
  for (let index = 0; index < assets.length; index++) {
    const asset = assets[index];
    const row: AssetExportEntry = { id: asset.id, name: asset.name, version: 'url' in asset ? asset.version : asset.folderSource?.version, status: 'failed', source: asset.folderSource?.path || ('sourceProjectName' in asset ? asset.sourceProjectName : undefined) };
    if (options.signal?.aborted) {
      items.push({ ...row, status: 'cancelled', error: '已取消，未导出。' });
      continue;
    }
    options.onProgress?.(index, assets.length, asset.name);
    try {
      const { bytes, extension } = await reader(asset, options.signal);
      options.signal?.throwIfAborted();
      if (size + bytes.byteLength > 512 * 1024 * 1024) throw new Error('本批原文件超过 512 MB，请分批导出此文件。');
      const category = 'url' in asset ? state.assetCategories?.find(c => c.id === assetCategoryId(state, asset))?.name || '未分类' : '项目文件';
      const folder = 'url' in asset ? exportFolderSegments(state, asset.folderId) : (asset.relativePath?.replace(/\\/g, '/').split('/').slice(0, -1).map(safeExportSegment) || []);
      const ext = extension.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'bin';
      const base = safeExportSegment(asset.name.replace(new RegExp(`\\.${ext}$`, 'i'), ''));
      const directory = [safeExportSegment(category), ...folder].join('/');
      let path = `${directory}/${base}.${ext}`, number = 2;
      while (used.has(path.toLocaleLowerCase())) path = `${directory}/${base} (${number++}).${ext}`;
      used.add(path.toLocaleLowerCase()); size += bytes.byteLength; entries[path] = bytes;
      items.push({ ...row, status: 'success', path, category, tags: 'url' in asset ? asset.tags || [] : [] });
    } catch (error) {
      items.push({ ...row, status: options.signal?.aborted ? 'cancelled' : 'failed', error: options.signal?.aborted ? '已取消，未导出。' : (error as Error).message });
    }
    options.onProgress?.(index + 1, assets.length, asset.name);
  }
  if (options.signal?.aborted) return { report: { status: 'cancelled', items: items.map(item => item.status === 'success' ? { ...item, status: 'cancelled', error: '已取消，未写出 ZIP。' } : item) } };
  const succeeded = items.filter(item => item.status === 'success');
  const report: AssetExportReport = { status: !succeeded.length ? 'failed' : succeeded.length === items.length ? 'downloaded' : 'partial', items };
  entries['资产清单.json'] = strToU8(JSON.stringify(items, null, 2));
  if (succeeded.length !== items.length) entries['导出失败清单.json'] = strToU8(JSON.stringify(items.filter(item => item.status !== 'success'), null, 2));
  // A manifest-only archive is useful when every original is missing.
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const abort = () => { terminate(); reject(new DOMException('已取消导出', 'AbortError')); };
    const terminate = zip(entries, { level: 0 }, (error, data) => { options.signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(data); });
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
  }).catch(error => { if (options.signal?.aborted) return undefined; throw error; });
  if (!bytes) return { report: { status: 'cancelled', items: items.map(item => item.status === 'success' ? { ...item, status: 'cancelled', error: '已取消，未写出 ZIP。' } : item) } };
  return { bytes, report };
}

export async function exportAssets(state: StudioState, assets: ExportMaterial[], archiveName = 'Twin-Stars-资产', options: AssetExportOptions = {}): Promise<AssetExportReport> {
  if (assets.length === 1 && 'url' in assets[0] && !options.archive) {
    const asset = assets[0];
    try {
      options.signal?.throwIfAborted();
      const result = await saveOriginalImage(asset.url, asset.name);
      if (result.status === 'error') throw new Error(result.error || '原文件保存失败。');
      return { status: result.status === 'cancelled' ? 'cancelled' : 'downloaded', items: [{ id: asset.id, name: asset.name, version: asset.version, status: result.status === 'cancelled' ? 'cancelled' : 'success' }] };
    } catch (error) { return { status: 'failed', items: [{ id: asset.id, name: asset.name, status: 'failed', error: (error as Error).message }] }; }
  }
  const result = await buildAssetExport(state, assets, options);
  if (result.bytes) downloadFile(`${safeExportSegment(archiveName)}.zip`, new Blob([new Uint8Array(result.bytes).buffer], { type: 'application/zip' }));
  return result.report;
}
