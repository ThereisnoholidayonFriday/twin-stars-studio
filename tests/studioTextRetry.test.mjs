import { afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { createCallLedger } from '../desktop/call-ledger.cjs';

const config = { id: 'text', baseUrl: 'https://example.invalid', modelId: 'mock', concurrency: 1 };
const timeout = { ok: false, httpStatus: 524, errorCategory: 'provider_timeout', error: 'HTTP 524 · gateway timeout' };
const unavailable = { ok: false, httpStatus: 503, errorCategory: 'provider', error: 'HTTP 503 · service unavailable' };
const credentials = { list: async () => [] };
const directories = [];

it.each(['unavailable', 'truncated'])('keeps a reserved field repair to one provider request (%s)', async kind => {
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return kind === 'unavailable' ? unavailable : { ok: false, outputTruncated: true, partialText: '{"source_patches":[' }; });
  await expect(client.text(config, 'repair source fields', [], undefined, '', undefined, {}, { singleAttempt: true })).rejects.toBeTruthy();
  expect(calls).toBe(1);
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(directories.splice(0).map(directory => fs.rm(directory, { recursive: true, force: true })));
});
async function settleTimers(request) {
  const outcome = request.then(value => ({ value }), error => ({ error }));
  await vi.runAllTimersAsync();
  return outcome;
}

it('retries a transient vision/text response and records each request separately', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-text-retry-'));
  directories.push(directory);
  const ledger = createCallLedger(directory), requests = [], events = [];
  const client = createStudioModels(credentials, async input => {
    requests.push(input);
    return requests.length === 1 ? unavailable : { ok: true, text: 'read fragment', usage: { total_tokens: 12 } };
  }, ledger);
  expect(await client.text(config, 'read image', ['synthetic-image'], undefined, '', event => events.push(event), {}, { runId: 'run', callId: 'initial', role: 'vision' })).toBe('read fragment');
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(events.find(event => event.stage === 'retrying')).toMatchObject({ retry: 1, maxRetries: 2, httpStatus: 503 });
  const report = await ledger.list('run');
  expect(report).toMatchObject({ total: 2, uncertain: 1, tokens: 12 });
  expect(new Set(report.rows.map(row => row.callId)).size).toBe(2);
  expect(report.rows.every(row => row.action === 'chat' && row.role === 'vision')).toBe(true);
});

it('shares the two-retry budget across continuation segments and retains their checkpoint', async () => {
  vi.useFakeTimers();
  const results = [unavailable, { ok: false, outputTruncated: true, partialText: 'first' },
    unavailable, { ok: false, outputTruncated: true, partialText: 'second' }, unavailable];
  const requests = [], checkpoints = [];
  const client = createStudioModels(credentials, async input => { requests.push(input); return results.shift(); });
  const { error } = await settleTimers(client.text(config, 'read', [], undefined, '', event => {
    if (event.partialText) checkpoints.push(event.partialText);
  }));
  expect(requests).toHaveLength(5);
  expect(error).toMatchObject({ httpStatus: 503, category: 'provider', partialText: 'firstsecond', parts: 2 });
  expect(checkpoints).toEqual(['first', 'firstsecond']);
  expect(requests.at(-1).messages.at(-2).content).toBe('firstsecond');
  const resumed = createStudioModels(credentials, async input => {
    expect(input.messages.at(-2).content).toBe('firstsecond');
    return { ok: true, text: 'last' };
  });
  expect(await resumed.text(config, 'read', [], undefined, '', undefined, error)).toBe('firstsecondlast');
});

it.each([500, 502, 503])('limits a continuously unavailable text service (HTTP %s) to three attempts', async httpStatus => {
  vi.useFakeTimers();
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return { ...unavailable, httpStatus }; });
  const { error } = await settleTimers(client.text(config, 'read'));
  expect(calls).toBe(3);
  expect(error).toMatchObject({ httpStatus, category: 'provider' });
});

it.each([408, 504, 524])('does not replay HTTP %s even without a timeout category or task ID', async httpStatus => {
  const requests = [], events = [];
  const client = createStudioModels(credentials, async input => {
    requests.push(input);
    return { ...timeout, httpStatus, errorCategory: undefined };
  });
  await expect(client.text(config, 'read', [], undefined, '', event => events.push(event))).rejects.toMatchObject({ httpStatus });
  expect(requests).toHaveLength(1);
  expect(events.some(event => event.stage === 'retrying')).toBe(false);
});

it('retains a continuation checkpoint after a gateway timeout without changing model settings', async () => {
  const model = Object.freeze({ ...config, modelId: 'same-analysis-model', reasoningEffort: 'high', maxTokens: 8192, temperature: 0.4 });
  const requests = [], checkpoints = [];
  const client = createStudioModels(credentials, async input => {
    requests.push(input);
    return requests.length === 1 ? { ok: false, outputTruncated: true, partialText: 'first' } : timeout;
  });
  const error = await client.text(model, 'read', [], undefined, '', event => {
    if (event.partialText) checkpoints.push(event.partialText);
  }).catch(error => error);
  expect(requests).toHaveLength(2);
  expect(error).toMatchObject({ httpStatus: 524, category: 'provider_timeout', partialText: 'first', parts: 1 });
  expect(checkpoints).toEqual(['first']);
  const resumed = createStudioModels(credentials, async input => {
    requests.push(input);
    expect(input.messages.at(-2).content).toBe('first');
    return { ok: true, text: 'last' };
  });
  expect(await resumed.text(model, 'read', [], undefined, '', undefined, error)).toBe('firstlast');
  expect(requests.every(input => input.config === model)).toBe(true);
});

it.each(['quota', 'authentication', 'permission', 'configuration', 'context_limit', 'parameters', 'rate_limit', 'unknown_submit', 'provider_timeout'])
('does not retry a %s error even when its status looks transient', async category => {
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return { ...unavailable, errorCategory: category }; });
  await expect(client.text(config, 'read')).rejects.toMatchObject({ category });
  expect(calls).toBe(1);
});

it.each([
  { ok: false, error: 'network interrupted' },
  { ...unavailable, httpStatus: undefined },
  { ...unavailable, taskId: 'already-submitted' },
  { ...unavailable, httpStatus: 429 },
])('does not retry unknown submissions, missing HTTP responses, or rate limits (%j)', async result => {
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return result; });
  await expect(client.text(config, 'read')).rejects.toThrow();
  expect(calls).toBe(1);
});

it.each([
  { httpStatus: 524, errorCategory: 'provider_timeout' },
  { httpStatus: 503, errorCategory: 'provider_timeout' },
  { httpStatus: 503, errorCategory: 'unknown_submit' },
  { httpStatus: 503, errorCategory: 'provider', taskId: 'already-submitted' },
])('recognizes non-retryable metadata inside providerResult (%j)', async providerResult => {
  let calls = 0;
  const failure = Object.assign(new Error('provider failure'), { providerResult });
  const client = createStudioModels(credentials, async () => { calls++; throw failure; });
  await expect(client.text(config, 'read')).rejects.toBe(failure);
  expect(calls).toBe(1);
});

it('recognizes a transient providerResult without losing its retry progress status', async () => {
  vi.useFakeTimers();
  let calls = 0; const events = [];
  const client = createStudioModels(credentials, async () => {
    if (++calls === 1) throw Object.assign(new Error('provider failure'), { providerResult: unavailable });
    return { ok: true, text: 'read fragment' };
  });
  const { value } = await settleTimers(client.text(config, 'read', [], undefined, '', event => events.push(event)));
  expect(value).toBe('read fragment'); expect(calls).toBe(2);
  expect(events.find(event => event.stage === 'retrying')).toMatchObject({ httpStatus: 503, retry: 1 });
});

it.each(['image', 'chat'])('does not add retries to a direct %s call', async action => {
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return unavailable; });
  await expect(client.call(config, action)).rejects.toMatchObject({ httpStatus: 503, category: 'provider' });
  expect(calls).toBe(1);
});

it.each(['retrying', 'queued'])('honors a workflow pause at %s without submitting the retry', async stage => {
  vi.useFakeTimers();
  let calls = 0, queued = 0;
  const pause = Object.assign(new Error('paused'), { code: 'PAUSED' });
  const client = createStudioModels(credentials, async () => { calls++; return unavailable; });
  const { error } = await settleTimers(client.text(config, 'read', [], undefined, '', event => {
    if (event.stage === 'queued') queued++;
    if (event.stage === stage && (stage !== 'queued' || queued === 2)) throw pause;
  }, { partialText: 'saved segment', parts: 1 }));
  expect(error).toMatchObject({ code: 'PAUSED', partialText: 'saved segment', parts: 1 });
  expect(calls).toBe(1);
});

it('can abort during the backoff without issuing another request', async () => {
  vi.useFakeTimers();
  let calls = 0;
  const controller = new AbortController();
  const client = createStudioModels(credentials, async () => { calls++; return unavailable; });
  const { error } = await settleTimers(client.text(config, 'read', [], controller.signal, '', event => {
    if (event.stage === 'retrying') setTimeout(() => controller.abort(), 100);
  }, { partialText: 'saved segment', parts: 1 }));
  expect(error).toMatchObject({ name: 'AbortError', partialText: 'saved segment', parts: 1 });
  expect(calls).toBe(1);
});
