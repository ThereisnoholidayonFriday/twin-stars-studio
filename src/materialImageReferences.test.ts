import { afterEach, expect, it, vi } from 'vitest';
import { embedLocalMaterialImages } from './materialImageReferences';
import { prepareModelImages } from './modelReferences';
import { readExportImage } from './assetExports';
import type { Asset } from './types';
const source = 'twin-stars://studio/material-images/' + 'a'.repeat(64) + '.png';
afterEach(() => vi.unstubAllGlobals());
function browser() {
  const fetcher = vi.fn(async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png', 'content-length': '4' } }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('FileReader', class {
    result = ''; onload?: () => void;
    async readAsDataURL(blob: Blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload?.(); }
  });
  return fetcher;
}
it('embeds all nested references once, retains unrelated data and does not mutate the workspace', async () => {
  const fetcher = browser();
  const input = { assets: [{ url: source }], canvases: [{ nodes: [{ data: { url: source } }] }], text: 'keep' };
  const result = await embedLocalMaterialImages(input);
  expect(result.assets[0].url).toBe('data:image/png;base64,iVBORw==');
  expect(result.canvases[0].nodes[0].data.url).toBe(result.assets[0].url);
  expect(result.text).toBe('keep'); expect(input.assets[0].url).toBe(source);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('resolves the same saved original for model references and original-image export', async () => {
  browser();
  const asset = { url: source, name: 'original' } as Asset;
  expect(await prepareModelImages([asset], new AbortController().signal)).toEqual(['data:image/png;base64,iVBORw==']);
  expect(await readExportImage(asset)).toEqual({ bytes: new Uint8Array([137, 80, 78, 71]), extension: 'png' });
});
it('fails export on missing bytes or an excessive original before reading its body', async () => {
  const fetcher = browser();
  fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(embedLocalMaterialImages({ url: source })).rejects.toThrow('停止导出');
  fetcher.mockResolvedValueOnce(new Response(null, { headers: { 'content-length': String(200 * 1024 ** 2) } }));
  await expect(embedLocalMaterialImages({ url: source })).rejects.toThrow('分批导出');
});
