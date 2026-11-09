import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const createThumbnail = vi.hoisted(() => vi.fn<(source: string, size?: { width: number; height: number }) => Promise<string>>());
vi.mock('../imageThumbnail', () => ({ createImageThumbnail: createThumbnail }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  createThumbnail.mockReset();
  createThumbnail.mockImplementation(async source => `blob:thumb-${source}`);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('shares one decode across the card, operation references and sidebar', async () => {
  const { retainImageThumbnail } = await import('./useImageThumbnail');
  const card = retainImageThumbnail('large-image', { width: 4096, height: 3072 });
  const reference = retainImageThumbnail('large-image');
  const sidebar = retainImageThumbnail('large-image', { width: 4096, height: 3072 });
  await vi.runAllTimersAsync();
  expect(await Promise.all([card.promise, reference.promise, sidebar.promise])).toEqual(['blob:thumb-large-image', 'blob:thumb-large-image', 'blob:thumb-large-image']);
    expect(createThumbnail).toHaveBeenCalledExactlyOnceWith('large-image', { width: 4096, height: 3072 }, undefined);
  card.release(); reference.release(); sidebar.release();
  const again = retainImageThumbnail('large-image');
  expect(again.url).toBe('blob:thumb-large-image');
  await vi.runAllTimersAsync();
  expect(createThumbnail).toHaveBeenCalledOnce();
  again.release();
});

it('reuses the uploaded File for prewarming and shares it with mounted consumers', async () => {
  const { primeImageThumbnail, retainImageThumbnail } = await import('./useImageThumbnail');
  const file = new Blob(['uploaded jpeg'], { type: 'image/jpeg' });
  const warm = primeImageThumbnail('uploaded-data-url', { width: 6000, height: 4000 }, file);
  const card = retainImageThumbnail('uploaded-data-url');
  await vi.runAllTimersAsync();
  expect(await warm).toBe('blob:thumb-uploaded-data-url');
  expect(await card.promise).toBe('blob:thumb-uploaded-data-url');
  expect(createThumbnail).toHaveBeenCalledExactlyOnceWith('uploaded-data-url', { width: 6000, height: 4000 }, file);
  card.release();
});

it('skips an abandoned queued decode and resumes when the image is shown again', async () => {
  const { retainImageThumbnail } = await import('./useImageThumbnail');
  const hidden = retainImageThumbnail('offscreen');
  hidden.release(); hidden.release();
  await vi.runAllTimersAsync();
  expect(await hidden.promise).toBeUndefined();
  expect(createThumbnail).not.toHaveBeenCalled();
  const shown = retainImageThumbnail('offscreen');
  await vi.runAllTimersAsync();
  expect(await shown.promise).toBe('blob:thumb-offscreen');
  shown.release();
});

it('keeps the original visible if preview conversion fails', async () => {
  createThumbnail.mockRejectedValueOnce(new Error('Image decoder unavailable'));
  const { retainImageThumbnail } = await import('./useImageThumbnail');
  const card = retainImageThumbnail('original-image');
  await vi.runAllTimersAsync();
  expect(await card.promise).toBe('original-image');
  card.release();
});

it('evicts only unused preview URLs and never revokes original bytes', async () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const { retainImageThumbnail } = await import('./useImageThumbnail');
  const visible = retainImageThumbnail('visible');
  const unused = Array.from({ length: 26 }, (_, index) => retainImageThumbnail(`unused-${index}`));
  await vi.runAllTimersAsync();
  unused.forEach(entry => entry.release());
  expect(revoke).toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalledWith('blob:thumb-visible');
  expect(revoke.mock.calls.every(([url]) => String(url).startsWith('blob:thumb-unused-'))).toBe(true);
  visible.release();
});
