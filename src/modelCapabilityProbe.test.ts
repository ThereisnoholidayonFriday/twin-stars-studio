import { afterEach, expect, it, vi } from 'vitest';
import { blackWhiteMaskToAlpha, capabilityProbeInput, capabilityProbeOutcome, probeModelCapability } from './modelCapabilityProbe';
import type { ModelResult } from './modelApi';
import type { ModelConfig } from './types';

const base: ModelResult = { ok: false, elapsedMs: 1, checkedAt: '2026-11-09T01:00:00.000Z' };
afterEach(() => vi.unstubAllGlobals());
it('keeps connection, empty output, truncation, auth and timeout separate from capability evidence', () => {
  for (const result of [
    { ...base, ok: true, connectionOnly: true, text: 'connected' },
    { ...base, ok: true, models: [], text: 'available' },
    { ...base, ok: true, text: '' },
    { ...base, ok: true, text: 'partial', outputTruncated: true },
    { ...base, httpStatus: 401, error: 'Unauthenticated' },
    { ...base, httpStatus: 524, error: 'Timeout' },
    { ...base, httpStatus: 400, error: 'Invalid image size' },
  ]) expect(capabilityProbeOutcome('text', result)).toBe('unverified');
  expect(capabilityProbeOutcome('image', { ...base, ok: true, text: 'image description' })).toBe('unverified');
  expect(capabilityProbeOutcome('vision', { ...base, ok: true, images: ['image'] })).toBe('unverified');
});
it('records only valid requested output or an explicit capability rejection', () => {
  expect(capabilityProbeOutcome('text', { ...base, ok: true, text: '正文' })).toBe('verified');
  expect(capabilityProbeOutcome('edit', { ...base, ok: true, images: ['data:image/png;base64,pixels'] })).toBe('verified');
  expect(capabilityProbeOutcome('vision', { ...base, httpStatus: 400, error: 'This model does not support image inputs.' })).toBe('failed');
  expect(capabilityProbeOutcome('mask', { ...base, httpStatus: 422, error: 'mask is not supported' })).toBe('failed');
});
it('requires real references and passes native mask separately instead of as a second reference', () => {
  expect(() => capabilityProbeInput('vision')).toThrow('图片');
  expect(() => capabilityProbeInput('mask', 'source')).toThrow('蒙版');
  expect(capabilityProbeInput('mask', 'source', 'alpha-mask')).toMatchObject({ action: 'image', options: { images: ['source'], mask: 'alpha-mask' } });
  expect(capabilityProbeInput('vision', 'source')).toMatchObject({ action: 'chat', options: { messages: [{ images: ['source'] }] } });
});
it('translates the visible white edit region to transparent native mask pixels', () => {
  const pixels = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255]);
  expect(Array.from(blackWhiteMaskToAlpha(pixels))).toEqual([255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 127]);
  expect(pixels[0]).toBe(0);
  expect(() => blackWhiteMaskToAlpha(new Uint8ClampedArray([255, 255, 255, 0]))).toThrow('不透明');
});
it('performs one explicitly requested capability call with multi-capability image-category config', async () => {
  const model: ModelConfig = { id: 'multi', name: 'multi', modelId: 'test', provider: 'test', baseUrl: 'http://localhost/v1', category: 'image', capabilities: ['text', 'vision', 'image', 'edit', 'mask'], status: 'unverified', concurrency: 1 };
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: { ...base, ok: true, text: '连接正常' } })));
  vi.stubGlobal('fetch', fetcher);
  const result = await probeModelCapability(model, 'text', '', new AbortController().signal);
  expect(result.ok).toBe(true);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(JSON.parse((fetcher.mock.calls as unknown as [string, RequestInit][])[0][1].body as string)).toMatchObject({ action: 'chat' });
});
