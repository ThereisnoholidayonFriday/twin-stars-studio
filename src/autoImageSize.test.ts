import { afterEach, expect, it, vi } from 'vitest';
import { resolveAutoImageSize } from './imageSizing';
import { resolveOperationSize } from './canvasOperations';
import { workbenchImageSettings, resolveWorkbenchImageOutput } from './workbenchImageSettings';
import { requestWorkbenchModel } from './workbenchModel';
import { requestCanvasModel } from './canvasModel';
import { checkImageOutputs, imageTargetLabel } from './imageOutputCheck';
// @ts-expect-error JavaScript bridge boundary, exercised through real request payloads.
import { buildModelRequest } from '../server/modelBridge.mjs';
import type { Asset, ModelConfig } from './types';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=';
const model: ModelConfig = { id: 'test', name: 'test', provider: 'custom', baseUrl: 'http://localhost/v1', modelId: 'mock', category: 'image', capabilities: ['image', 'edit'], status: 'unverified', concurrency: 1, protocol: 'openai' };
const ref = (width: number, height: number): Asset => ({ id: `${width}-${height}`, name: '合成参考图', url: png, width, height, version: 1, origin: 'import', status: 'source', createdAt: '2026-11-06' });
afterEach(() => vi.unstubAllGlobals());

it.each(['生成16:9的横版画面', '画幅比例：16：9', '目标 1600px × 900px', '输出宽1600，高900', 'aspect ratio = 16/9'])(
  'uses prompt dimensions before reference dimensions: %s', prompt => {
    expect(resolveAutoImageSize(prompt, ref(900, 1600), '4K')).toMatchObject({ width: 4096, height: 2304, conflict: false });
  },
);
it.each(['1K', '2K', '4K'] as const)('uses the selected %s with the first reference', resolution => {
  const settings = workbenchImageSettings({ ratio: 'auto', resolution });
  const edge = { '1K': 1024, '2K': 2048, '4K': 4096 }[resolution];
  const output = resolveWorkbenchImageOutput(settings, '保留产品，改变背景', [ref(900, 1600), ref(1600, 900)]);
  expect(output.size).toBe(`${edge * 9 / 16}x${edge}`);
  expect(output).not.toHaveProperty('aspectRatio');
  expect(output.imageResolution).toBe(resolution);
});
it('uses matching declarations once, blocks conflicting ratios, and does not mistake product units for canvas sizes', () => {
  expect(resolveAutoImageSize('输出1200×800，2400×1600，比例3:2').conflict).toBe(false);
  expect(resolveAutoImageSize('1600×900，画幅1:1').conflict).toBe(true);
  expect(resolveAutoImageSize('画幅1:0').conflict).toBe(true);
  expect(resolveAutoImageSize('产品80×120cm，拍摄时间09:16:00')).toMatchObject({ aspectRatio: 'auto', conflict: false });
  expect(() => resolveWorkbenchImageOutput(workbenchImageSettings({ ratio: 'auto' }), '', [ref(0, 0), ref(900, 1600)])).toThrow('第一张');
});
it('preserves manual settings and does not let project defaults silently force Auto to a rectangle', () => {
  expect(resolveOperationSize({ sizeMode: 'custom', width: 1200, height: 1600, prompt: '16:9', resolution: '4K' })).toMatchObject({ width: 1200, height: 1600, source: 'custom' });
  expect(resolveOperationSize({ sizeMode: 'auto', prompt: '营造舒适氛围', defaults: { width: 800, height: 1600 }, resolution: '4K' })).toMatchObject({ aspectRatio: 'auto', source: 'model', conflict: false });
});
it.each([
  { prompt: '画面 1600×900', references: [ref(900, 1600)], size: '4096x2304' },
  { prompt: '画面比例4:5', references: [ref(1600, 900)], size: '3277x4096' },
  { prompt: '柔和自然光', references: [ref(900, 1600), ref(1600, 900)], size: '2304x4096' },
  { prompt: '展现广阔的山谷', references: [], size: undefined },
])('sends resolved workbench fields through the actual model API: $prompt', async ({ prompt, references, size }) => {
  const bodies: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, request) => { bodies.push(JSON.parse(request.body)); return new Response(JSON.stringify({ data: { ok: true, images: [png], elapsedMs: 1 } })); }));
  const result = await requestWorkbenchModel(model, prompt, [], new AbortController().signal, references, [], undefined, undefined, workbenchImageSettings({ ratio: 'auto', resolution: '4K' }));
  expect(result.delivery).toBe('complete'); expect(bodies).toHaveLength(1);
  expect(bodies[0].size).toBe(size); expect(bodies[0].imageResolution).toBe('4K');
  expect(bodies[0].aspectRatio).toBe(size ? undefined : 'auto');
  expect(bodies[0].images).toEqual(references.map(reference => reference.url));
  if (size) expect(bodies[0].prompt).not.toContain('不限定固定比例');
});
it('sends no fixed canvas size in prompt-only Auto and validates resolution without inventing a square target', async () => {
  let body: any;
  vi.stubGlobal('fetch', vi.fn(async (_url, request) => { body = JSON.parse(request.body); return new Response(JSON.stringify({ data: { ok: true, images: [png] } })); }));
  const size = resolveOperationSize({ sizeMode: 'auto', prompt: '一幅自然风景', resolution: '2K' });
  const result = await requestCanvasModel({ operation: 'generate', model, prompt: '一幅自然风景', references: [], size, aspectRatio: size.aspectRatio, resolution: '2K' }, new AbortController().signal);
  expect(result.ok).toBe(true); expect(body).toMatchObject({ aspectRatio: 'auto', imageResolution: '2K' }); expect(body).not.toHaveProperty('size');
  expect(body.prompt).toContain('决定合适的画幅比例');
  const target = { size, resolution: '2K' as const, nativeTier: false, count: 1 };
  expect(checkImageOutputs([{ width: 2048, height: 1152 }], target)).toEqual([]);
  expect(checkImageOutputs([{ width: 1152, height: 2048 }], target)).toEqual([]);
  expect(checkImageOutputs([{ width: 1024, height: 576 }], target)).toHaveLength(1);
  expect(imageTargetLabel(target)).not.toContain('2048 × 2048');
  expect(checkImageOutputs([{ width: 2752, height: 1536 }], { ...target, nativeTier: true })).toEqual([]);
});
it.each(['openai', 'gemini'] as const)('preserves resolved Auto constraints through the %s provider adapter', protocol => {
  const settings = workbenchImageSettings({ ratio: 'auto', resolution: '2K' });
  const output = resolveWorkbenchImageOutput(settings, '图片16:9', []);
  const request = buildModelRequest({ ...output, prompt: '图片16:9', action: 'image', token: 'mock', config: { ...model, baseUrl: 'https://example.invalid/v1', protocol } });
  const body = JSON.parse(request.options.body);
  if (protocol === 'gemini') expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '2K' });
  else expect(body.size).toBe('2048x1152');
});
