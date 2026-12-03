import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createStudioModels } = require('../desktop/studio-models.cjs');
const { createWorkflowRunner } = require('../desktop/workflow-runner.cjs');
const model = (id, baseUrl = `https://${id}.invalid/v1`) => ({ id, modelId: 'mimo-v2.6-flash', name: id, baseUrl, capabilities: ['text', 'vision'] });
const limited = { ok: false, httpStatus: 429, errorCategory: 'rate_limit', error: 'limited' };

it('uses latest roles for old/resumed projects without rewriting approved historical snapshots', async () => {
  const old = model('old'), next = model('next'), ocr = { ...model('ocr'), modelId: 'glm-ocr', capabilities: ['ocr'] };
  let config = { models: [old, next, ocr], defaults: { analysis: old.id, reading: '', image: '' } };
  const p = { run: { modelIds: { analysis: old.id }, modelConfigs: { analysis: old }, execution: { analysisModel: old } } };
  const before = structuredClone(p);
  const runner = createWorkflowRunner({ settings: async () => config });
  expect((await runner.configuration(p, 'analysis')).id).toBe('old');
  config = { ...config, defaults: { ...config.defaults, analysis: next.id, reading: ocr.id } };
  expect((await runner.configuration(p, 'analysis')).id).toBe('next');
  expect((await runner.configuration(p, 'vision')).id).toBe('next');
  expect((await runner.configuration(p, 'reading')).id).toBe('next');
  expect((await runner.configuration(p, 'ocr')).id).toBe('ocr');
  config.models = config.models.map(m => m.id === next.id ? { ...m, baseUrl: 'https://edited.invalid' } : m);
  expect((await runner.configuration(p, 'analysis')).baseUrl).toBe('https://edited.invalid');
  expect(p).toEqual(before);
});

it('switches actual transport and streaming mode during rejected-request backoff within one second', async () => {
  vi.useFakeTimers();
  try {
    let selected = model('limited-bigmodel', 'https://open.bigmodel.cn/api/paas/v4');
    const calls = [], events = [];
    const service = createStudioModels({ list: async () => [] }, async request => {
      calls.push({ id: request.config.id, stream: request.stream });
      return calls.length === 1 ? limited : { ok: true, text: 'new model answer' };
    });
    const value = service.text(selected, 'hello', [], undefined, '', e => events.push(e), {}, { platformQueue: true, stream: true, singleAttempt: true, resolveModel: async () => selected });
    await vi.advanceTimersByTimeAsync(10);
    const waiting = events.find(e => e.stage === 'rate_limited');
    expect(waiting.retryAt - Date.now()).toBeGreaterThan(14000);
    selected = model('new-platform');
    await vi.advanceTimersByTimeAsync(1100);
    expect(await value).toBe('new model answer');
    expect(calls).toEqual([{ id: 'limited-bigmodel', stream: true }, { id: 'new-platform', stream: false }]);
    expect(events.filter(e => e.stage === 'requesting').map(e => e.model.id)).toEqual(['limited-bigmodel', 'new-platform']);
    await vi.advanceTimersByTimeAsync(1800000);
    expect(calls).toHaveLength(2);
  } finally { vi.useRealTimers(); }
});

it('leaves a cooled-down old account queue when the selection moves to another provider', async () => {
  vi.useFakeTimers();
  try {
    const old = model('queue-old'), next = model('queue-new');
    const first = createStudioModels({ list: async () => [] }, async () => limited);
    await expect(first.call(old, 'chat', {}, undefined, undefined, { platformQueue: true, rateLimitRetries: 0 })).rejects.toThrow('limited');
    let selected = old;
    const calls = [];
    const second = createStudioModels({ list: async () => [] }, async request => { calls.push(request.config.id); return { ok: true, text: 'ok' }; });
    const value = second.call(old, 'chat', {}, undefined, undefined, { platformQueue: true, resolveModel: async () => selected });
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toEqual([]);
    selected = next;
    await vi.advanceTimersByTimeAsync(1100);
    expect((await value).text).toBe('ok');
    expect(calls).toEqual(['queue-new']);
  } finally { vi.useRealTimers(); }
});

it('keeps an in-flight image submission bound to its original model after settings change', async () => {
  let selected = model('inflight-old'), release, started;
  const ready = new Promise(r => started = r), gate = new Promise(r => release = r);
  const calls = [];
  const service = createStudioModels({ list: async () => [] }, async request => {
    calls.push(request.config.id); started(); await gate;
    return { ...limited, taskId: 'already-accepted' };
  });
  const value = service.call(selected, 'image', {}, undefined, undefined, { platformQueue: true, resolveModel: async () => selected }).catch(e => e);
  await ready; selected = model('inflight-new'); release();
  expect((await value).taskId).toBe('already-accepted');
  expect(calls).toEqual(['inflight-old']);
});

it('leaves long Retry-After windows for manual recovery without replay and keeps short backoff cancellable', async () => {
  vi.useFakeTimers();
  try {
    let count = 0;
    const events = [];
    const service = createStudioModels({ list: async () => [] }, async () => ++count < 3 ? { ...limited, retryAfterMs: 1200000 } : { ok: true, text: 'ok' });
    const value = service.call(model('long-backoff'), 'chat', {}, undefined, e => events.push(e), { platformQueue: true }).catch(e => e);
    await vi.advanceTimersByTimeAsync(10);
    expect((await value).providerResult.retryAfterMs).toBe(1200000);
    expect(count).toBe(1);
    await vi.advanceTimersByTimeAsync(2400000);
    expect(count).toBe(1);
    const abort = new AbortController();
    const cancelled = createStudioModels({ list: async () => [] }, async () => limited).call(model('cancel-wait'), 'chat', {}, abort.signal, undefined, { platformQueue: true }).catch(e => e);
    await vi.advanceTimersByTimeAsync(10); abort.abort(new Error('paused'));
    expect((await cancelled).message).toBe('paused');
  } finally { vi.useRealTimers(); }
});
