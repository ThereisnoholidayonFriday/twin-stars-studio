import { downloadFile, readFile } from "./utils";

/** Every save gets its own suggested name, including repeated exports of one result. */
export function uniqueImageDownloadName(name: string) {
  const base = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.(png|jpe?g|webp|gif|bmp|avif)$/i, '').trim().slice(0, 80) || '图片';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').replace('Z', '');
  return `${base}-${stamp}-${crypto.randomUUID().slice(0, 8)}`;
}

/** Embed original bytes in the saved project so provider URLs may expire safely. */
export async function cacheProjectImage(url: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (url.startsWith("data:image/")) return url;
  if (/^twin-stars:\/\/studio\/material-images\/[a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif)$/.test(url)) return url;
  if (window.studioDesktop?.images?.cache) {
    const result = await window.studioDesktop.images.cache(url);
    signal?.throwIfAborted();
    if (!result.source) throw new Error(result.error || "原图未能保存到项目。");
    return result.source;
  }
  const response = await fetch(url, {
    credentials: "omit",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("原图下载失败，远程链接可能过期。");
  const blob = await response.blob();
  if (!blob.type.startsWith("image/") || blob.size > 2400 * 1024 * 1024)
    throw new Error("原图格式无效或超过 2400 MB。");
  const source = await readFile(
    new File([blob], "generated-image", { type: blob.type }),
  );
  signal?.throwIfAborted();
  return source;
}

export async function saveOriginalImage(url: string, name: string) {
  name = uniqueImageDownloadName(name);
  let source = url;
  if (window.studioDesktop?.images) {
    // Relative package assets and renderer Blob URLs must be read in their owning renderer.
    if (!/^(data:|https?:)/.test(source)) {
      const response = await fetch(source);
      if (!response.ok) throw new Error("无法读取原图。");
      const blob = await response.blob();
      if (blob.size > 2400 * 1024 * 1024) throw new Error("图片超过 2400 MB。");
      source = await readFile(new File([blob], name, { type: blob.type }));
    }
    const result = await window.studioDesktop.images.save({ source, name });
    if (result.status === "error")
      throw new Error(result.error || "保存失败。");
    return result;
  }
  // Browser fallback downloads original bytes; no canvas, resizing, framing or re-encoding.
  const response = await fetch(source, {
    credentials: "omit",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("无法下载原图，链接可能已过期。");
  const blob = await response.blob();
  if (!blob.type.startsWith("image/")) throw new Error("地址未返回图片。");
  if (blob.size > 2400 * 1024 * 1024) throw new Error("图片超过 2400 MB。");
  const ext = blob.type.split("/")[1].replace("jpeg", "jpg");
  const filename = `${name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\.(png|jpe?g|webp|gif|bmp|avif)$/i, "") || "图片"}.${ext}`;
  downloadFile(filename, blob);
  return { status: "downloaded" as const };
}
