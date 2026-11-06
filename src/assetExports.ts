import { strToU8, zip } from "fflate";
import type { Asset, SharedAsset, StudioState } from "./types";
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
): Promise<{ bytes: Uint8Array; extension: string }> {
  // The desktop cache reads remote images without renderer CORS restrictions.
  const source = /^https?:/i.test(asset.url)
    ? await cacheProjectImage(asset.url)
    : asset.url;
  let blob: Blob;
  if (source.startsWith("data:")) {
    // Desktop CSP allows displaying local data images, but not fetching them.
    // Decode the original bytes directly so ZIP exports preserve file contents.
    blob = imageDataUrlToBlob(source);
  } else {
    const response = await fetch(source, {
      credentials: "omit",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`无法读取「${asset.name}」的原图。`);
    blob = await response.blob();
  }
  const extension = imageExtensions[blob.type.split(";")[0]];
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
export async function exportAssets(
  state: StudioState,
  assets: SharedAsset[],
  archiveName = "Twin-Stars-资产",
) {
  if (assets.length === 1)
    return saveOriginalImage(assets[0].url, assets[0].name);
  const bytes = await buildAssetArchive(state, assets);
  downloadFile(
    `${safeExportSegment(archiveName)}.zip`,
    new Blob([new Uint8Array(bytes).buffer], { type: "application/zip" }),
  );
  return { status: "downloaded" as const };
}
