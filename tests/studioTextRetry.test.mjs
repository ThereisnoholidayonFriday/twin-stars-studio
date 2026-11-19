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


it('retains one uncertain ledger receipt without replaying a 503', async () => {
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'studio-text-unknown-')); directories.push(directory);
 const ledger=createCallLedger(directory); let calls=0;
 const client=createStudioModels(credentials,async()=>{calls++;return unavailable;},ledger);
 await expect(client.text(config,'read',[],undefined,'',undefined,{}, {runId:'run',callId:'initial'})).rejects.toMatchObject({httpStatus:503});
 expect(calls).toBe(1);expect(await ledger.list('run')).toMatchObject({total:1,uncertain:1});
});
it('preserves completed continuation segments on ambiguous submission',async()=>{
 const results=[{ok:false,outputTruncated:true,partialText:'first'},{ok:false,outputTruncated:true,partialText:'second'},unavailable];let calls=0;
 const client=createStudioModels(credentials,async()=>{calls++;return results.shift();});
 await expect(client.text(config,'read')).rejects.toMatchObject({httpStatus:503,partialText:'firstsecond',parts:2});expect(calls).toBe(3);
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


it('does not replay ambiguous metadata inside providerResult',async()=>{
 let calls=0;const failure=Object.assign(new Error('provider failure'),{providerResult:unavailable});
 const client=createStudioModels(credentials,async()=>{calls++;throw failure;});
 await expect(client.text(config,'read')).rejects.toBe(failure);expect(calls).toBe(1);
});
it.each(['image', 'chat'])('does not add retries to a direct %s call', async action => {
  let calls = 0;
  const client = createStudioModels(credentials, async () => { calls++; return unavailable; });
  await expect(client.call(config, action)).rejects.toMatchObject({ httpStatus: 503, category: 'provider' });
  expect(calls).toBe(1);
});


it.each(['queued','requesting'])('honors pause at %s before submission',async stage=>{
 let calls=0;const pause=Object.assign(new Error('paused'),{code:'PAUSED'});
 const client=createStudioModels(credentials,async()=>{calls++;return unavailable;});
 await expect(client.text(config,'read',[],undefined,'',event=>{if(event.stage===stage)throw pause;},{partialText:'saved',parts:1})).rejects.toMatchObject({code:'PAUSED',partialText:'saved',parts:1});expect(calls).toBe(0);
});
it('honors prior abort without losing saved segments',async()=>{
 let calls=0;const controller=new AbortController();controller.abort();
 const client=createStudioModels(credentials,async()=>{calls++;return unavailable;});
 await expect(client.text(config,'read',[],controller.signal,'',undefined,{partialText:'saved',parts:1})).rejects.toMatchObject({name:'AbortError',partialText:'saved',parts:1});expect(calls).toBe(0);
});
