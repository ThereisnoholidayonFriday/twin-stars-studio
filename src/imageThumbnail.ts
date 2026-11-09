/** Preview dimensions only; original image bytes are never modified. */
export type ThumbnailSourceSize = { width: number; height: number };
export function thumbnailDimensions(width: number, height: number, maxEdge = 1280) {
  if (![width, height, maxEdge].every(value => Number.isFinite(value) && value > 0))
    throw new Error('Invalid image dimensions');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** data: images are local bytes, not network requests. Fetching them violates
 * the desktop's connect-src policy even though img-src permits displaying them. */
export function imageDataUrlToBlob(source: string): Blob {
  const comma = source.indexOf(',');
  const header = source.slice(0, comma);
  const match = /^data:(image\/[^;,]+)(?:;[^,]*)?$/i.exec(header);
  if (comma < 0 || !match) throw new Error('Invalid image data URL');
  const payload = source.slice(comma + 1);
  let bytes: Uint8Array<ArrayBuffer>;
  if (/;base64(?:;|$)/i.test(header)) {
    const binary = atob(payload.includes('%') ? decodeURIComponent(payload) : payload);
    // Avoid the per-character callback/allocation path for multi-megabyte originals.
    bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  } else {
    // Percent escapes represent bytes, including non-UTF-8 raster data. Literal
    // text (for example an SVG) is UTF-8 encoded independently of those bytes.
    const parts: number[] = [];
    const encoder = new TextEncoder();
    for (let index = 0; index < payload.length;) {
      if (payload[index] === '%') {
        const hex = payload.slice(index + 1, index + 3);
        if (!/^[\da-f]{2}$/i.test(hex)) throw new Error('Invalid data URL escape');
        parts.push(parseInt(hex, 16));
        index += 3;
      } else {
        const nextEscape = payload.indexOf('%', index);
        const end = nextEscape < 0 ? payload.length : nextEscape;
        for (const byte of encoder.encode(payload.slice(index, end))) parts.push(byte);
        index = end;
      }
    }
    bytes = new Uint8Array(parts);
  }
  return new Blob([bytes], { type: match[1] });
}

/** Returns a display-only object URL, or the original URL for an already small
 * image. The caller owns a returned object URL that differs from the source. */
export async function createImageThumbnail(source: string, sourceSize?: ThumbnailSourceSize, sourceBlob?: Blob): Promise<string> {
  let temporaryUrl: string | undefined;
  let bitmap: ImageBitmap | undefined;
  let image: HTMLImageElement | undefined;
  try {
    let size: ThumbnailSourceSize | undefined;
    if (sourceSize && [sourceSize.width, sourceSize.height].every(value => Number.isFinite(value) && value > 0)) {
      size = thumbnailDimensions(sourceSize.width, sourceSize.height);
      if (size.width === sourceSize.width && size.height === sourceSize.height) return source;
    }
    let blob = sourceBlob;
    if (!blob && source.startsWith('data:')) {
      blob = imageDataUrlToBlob(source);
    } else if (!blob && !source.startsWith('blob:')) {
      const response = await fetch(source, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error('Image preview unavailable');
      blob = await response.blob();
    }
    if (size) {
      // The importer already read these dimensions. Decode compressed bytes
      // directly into a bounded bitmap instead of creating another full-size
      // HTML image and retaining both decoded copies through preview encoding.
      if (blob) {
        try {
          bitmap = await createImageBitmap(blob, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
        } catch {
          // Some image formats are supported by <img> but not ImageBitmap.
        }
      }
    }
    if (!bitmap) {
      image = new Image();
      image.decoding = 'async';
      if (blob) temporaryUrl = URL.createObjectURL(blob);
      // blob: URLs are decoded under img-src, never fetched (desktop CSP).
      image.src = temporaryUrl || source;
      await image.decode();
      size = thumbnailDimensions(image.naturalWidth, image.naturalHeight);
      if (size.width === image.naturalWidth && size.height === image.naturalHeight) return source;
      bitmap = await createImageBitmap(image, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
      // The resized bitmap owns its pixels, so release the original before encoding.
      image.removeAttribute('src');
      image = undefined;
    }
    if (!size) throw new Error('Image preview size unavailable');
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image preview canvas unavailable');
    context.drawImage(bitmap, 0, 0);
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }));
  } finally {
    bitmap?.close();
    image?.removeAttribute('src');
    if (temporaryUrl) URL.revokeObjectURL(temporaryUrl);
  }
}
