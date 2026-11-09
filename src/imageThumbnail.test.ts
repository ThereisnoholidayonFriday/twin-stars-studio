import { afterEach, describe, expect, it, vi } from 'vitest';
import { createImageThumbnail, imageDataUrlToBlob, thumbnailDimensions } from './imageThumbnail';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function browserImages(width: number, height: number) {
  const decode = vi.fn(async () => {});
  const removeSource = vi.fn();
  const images: { src: string }[] = [];
  vi.stubGlobal('Image', class {
    src = '';
    naturalWidth = width;
    naturalHeight = height;
    decode = decode;
    removeAttribute = removeSource;
    constructor() { images.push(this); }
  });
  const close = vi.fn();
  const bitmap = { close };
  const createBitmap = vi.fn(async () => bitmap);
  vi.stubGlobal('createImageBitmap', createBitmap);
  const convert = vi.fn(async () => new Blob(['preview'], { type: 'image/webp' }));
  const draw = vi.fn();
  const canvases: { width: number; height: number }[] = [];
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) { canvases.push(this); }
    getContext() { return { drawImage: draw }; }
    convertToBlob = convert;
  });
  const fetcher = vi.fn<typeof fetch>(async () => { throw new Error('CSP connect-src blocks this request'); });
  vi.stubGlobal('fetch', fetcher);
  let nextUrl = 0;
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:preview-${++nextUrl}`);
  const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return { decode, removeSource, images, close, bitmap, createBitmap, convert, draw, canvases, fetcher, createUrl, revokeUrl };
}

describe('canvas preview dimensions', () => {
  it('bounds the longest edge for wide, tall and square originals without enlargement', () => {
    expect(thumbnailDimensions(4000, 2000)).toEqual({ width: 1280, height: 640 });
    expect(thumbnailDimensions(1200, 24000)).toEqual({ width: 64, height: 1280 });
    expect(thumbnailDimensions(2048, 2048)).toEqual({ width: 1280, height: 1280 });
    expect(thumbnailDimensions(80, 120)).toEqual({ width: 80, height: 120 });
    expect(thumbnailDimensions(1, 10000)).toEqual({ width: 1, height: 1280 });
  });

  it('rejects missing and invalid decoded dimensions', () => {
    for (const value of [0, -1, Infinity, NaN]) expect(() => thumbnailDimensions(value, 100)).toThrow();
  });
});

describe('local image data URLs', () => {
  it('preserves original base64 bytes and MIME type without fetching', async () => {
    const blob = imageDataUrlToBlob('data:image/png;base64,AAH/gA==');
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0, 1, 255, 128]);
  });

  it('supports percent-encoded binary bytes and literal UTF-8 text', async () => {
    expect([...new Uint8Array(await imageDataUrlToBlob('data:image/png,%89PNG%00').arrayBuffer())]).toEqual([137, 80, 78, 71, 0]);
    expect(await imageDataUrlToBlob('data:image/svg+xml,%3Csvg%3E图片%3C/svg%3E').text()).toBe('<svg>图片</svg>');
    expect(() => imageDataUrlToBlob('data:text/plain;base64,AA==')).toThrow();
    expect(() => imageDataUrlToBlob('data:image/png,%XY')).toThrow();
  });
});

describe('desktop-compatible thumbnail generation', () => {
  it('uses uploaded bytes directly instead of decoding a second base64 copy', async () => {
    const env = browserImages(6000, 4000);
    const file = new Blob(['uploaded'], { type: 'image/jpeg' });
    // Invalid base64 deliberately verifies that the supplied File is used.
    expect(await createImageThumbnail('data:image/jpeg;base64,not-base64!', { width: 6000, height: 4000 }, file)).toBe('blob:preview-1');
    expect(env.fetcher).not.toHaveBeenCalled();
    expect(env.images).toHaveLength(0);
    expect(env.createBitmap).toHaveBeenCalledWith(file, { resizeWidth: 1280, resizeHeight: 853, resizeQuality: 'high' });
  });
  it('decodes known imported dimensions directly to a bounded bitmap without a full-size HTML image', async () => {
    const env = browserImages(4096, 3072);
    expect(await createImageThumbnail('data:image/png;base64,AA==', { width: 4096, height: 3072 })).toBe('blob:preview-1');
    expect(env.images).toHaveLength(0);
    expect(env.decode).not.toHaveBeenCalled();
    expect(env.createBitmap).toHaveBeenCalledWith(expect.any(Blob), { resizeWidth: 1280, resizeHeight: 960, resizeQuality: 'high' });
    expect(env.canvases).toMatchObject([{ width: 1280, height: 960 }]);
    expect(env.close).toHaveBeenCalledOnce();
    expect(env.createUrl).toHaveBeenCalledOnce();
  });

  it('falls back to HTML decoding when a format rejects direct bitmap decoding', async () => {
    const env = browserImages(4096, 3072);
    env.createBitmap.mockRejectedValueOnce(new Error('Unsupported bitmap source'));
    await expect(createImageThumbnail('data:image/png;base64,AA==', { width: 4096, height: 3072 })).resolves.toBe('blob:preview-2');
    expect(env.decode).toHaveBeenCalledOnce();
    expect(env.createBitmap).toHaveBeenCalledTimes(2);
    expect(env.close).toHaveBeenCalledOnce();
  });

  it('reuses a known small image without decoding or reading the bytes again', async () => {
    const env = browserImages(80, 120);
    expect(await createImageThumbnail('/small.png', { width: 80, height: 120 })).toBe('/small.png');
    expect(env.fetcher).not.toHaveBeenCalled();
    expect(env.decode).not.toHaveBeenCalled();
    expect(env.createBitmap).not.toHaveBeenCalled();
  });

  it('generates a bounded preview for an embedded long image without data: fetch', async () => {
    const env = browserImages(1200, 24000);
    const source = 'data:image/png;base64,AAH/gA==';
    expect(await createImageThumbnail(source)).toBe('blob:preview-2');
    expect(env.fetcher).not.toHaveBeenCalled();
    expect(env.images[0].src).toBe('blob:preview-1');
    expect(env.createBitmap).toHaveBeenCalledWith(env.images[0], { resizeWidth: 64, resizeHeight: 1280, resizeQuality: 'high' });
    expect(env.canvases).toMatchObject([{ width: 64, height: 1280 }]);
    expect(env.draw).toHaveBeenCalledWith(env.bitmap, 0, 0);
    expect(env.close).toHaveBeenCalledOnce();
    expect(env.removeSource).toHaveBeenCalledWith('src');
    expect(env.revokeUrl.mock.calls).toEqual([['blob:preview-1']]);
    expect(source).toBe('data:image/png;base64,AAH/gA==');
  });

  it('decodes a renderer-owned blob URL without fetching or revoking the original', async () => {
    const env = browserImages(4000, 2000);
    expect(await createImageThumbnail('blob:original')).toBe('blob:preview-1');
    expect(env.fetcher).not.toHaveBeenCalled();
    expect(env.images[0].src).toBe('blob:original');
    expect(env.revokeUrl).not.toHaveBeenCalled();
    expect(env.close).toHaveBeenCalledOnce();
  });

  it('keeps ordinary packaged and remote image loading working and releases downloaded bytes', async () => {
    const env = browserImages(4000, 2000);
    env.fetcher.mockResolvedValueOnce(new Response(new Blob(['original'], { type: 'image/png' })));
    expect(await createImageThumbnail('/images/chair.jpg')).toBe('blob:preview-2');
    expect(env.fetcher).toHaveBeenCalledWith('/images/chair.jpg', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(env.revokeUrl.mock.calls).toEqual([['blob:preview-1']]);
    expect(env.close).toHaveBeenCalledOnce();
  });

  it('keeps a small original and releases temporary decoding resources without enlarging it', async () => {
    const env = browserImages(80, 120);
    const source = 'data:image/png;base64,AA==';
    expect(await createImageThumbnail(source)).toBe(source);
    expect(env.createBitmap).not.toHaveBeenCalled();
    expect(env.convert).not.toHaveBeenCalled();
    expect(env.removeSource).toHaveBeenCalledWith('src');
    expect(env.revokeUrl).toHaveBeenCalledWith('blob:preview-1');
  });

  it('releases the source URL when decoding fails, leaving original bytes intact for fallback', async () => {
    const env = browserImages(4000, 2000);
    env.decode.mockRejectedValueOnce(new Error('decode failed'));
    await expect(createImageThumbnail('data:image/png;base64,AA==')).rejects.toThrow('decode failed');
    expect(env.revokeUrl).toHaveBeenCalledWith('blob:preview-1');
    expect(env.removeSource).toHaveBeenCalledWith('src');
    expect(env.createBitmap).not.toHaveBeenCalled();
  });

  it('closes the bitmap and decoding URL if preview encoding fails', async () => {
    const env = browserImages(4000, 2000);
    env.convert.mockRejectedValueOnce(new Error('encode failed'));
    await expect(createImageThumbnail('data:image/png;base64,AA==')).rejects.toThrow('encode failed');
    expect(env.close).toHaveBeenCalledOnce();
    expect(env.revokeUrl.mock.calls).toEqual([['blob:preview-1']]);
  });
});
