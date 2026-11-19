import { afterEach, expect, it, vi } from 'vitest';
import { saveOriginalImage, uniqueImageDownloadName, cacheProjectImage } from './imageDownloads';
afterEach(() => vi.unstubAllGlobals());
it('reuses migrated originals without sending local URLs to the remote-image bridge', async () => {
  const cache = vi.fn(); vi.stubGlobal('window', { studioDesktop: { images: { cache } } });
  const source = 'twin-stars://studio/material-images/' + 'a'.repeat(64) + '.png';
  expect(await cacheProjectImage(source)).toBe(source); expect(cache).not.toHaveBeenCalled();
});
it('suggests distinct filesystem-safe names for repeated saves in the same millisecond', () => {
  const first = uniqueImageDownloadName('图片生成: GPT image/1.png');
  const second = uniqueImageDownloadName('图片生成: GPT image/1.png');
  expect(first).not.toBe(second);
  expect(first).toMatch(/^图片生成_ GPT image_1-\d{8}-\d{6}\.\d{3}-[a-f0-9]{8}$/);
  expect(first).not.toMatch(/[<>:"/\\|?*]/);
  expect(uniqueImageDownloadName('长文件名'.repeat(80)).length).toBeLessThan(120);
});
it('passes a new name to the desktop save dialog for every download and leaves original bytes intact', async () => {
  const save = vi.fn().mockResolvedValue({ status: 'saved', filePath: 'image.png' });
  vi.stubGlobal('window', { studioDesktop: { images: { save } } });
  const source = 'data:image/png;base64,original';
  await saveOriginalImage(source, '图片生成.png');
  await saveOriginalImage(source, '图片生成.png');
  expect(save.mock.calls[0][0].source).toBe(source);
  expect(save.mock.calls[0][0].name).not.toBe(save.mock.calls[1][0].name);
});
