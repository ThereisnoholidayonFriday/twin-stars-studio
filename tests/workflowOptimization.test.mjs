import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomic, read, hash } from '../desktop/service-storage.cjs';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService, materialObservationKey } from '../desktop/material-service.cjs';
import { buildMaterialCache, fragmentSignatures } from '../desktop/material-cache.cjs';
import { createSourceObserver, SOURCE_PROTOCOL } from '../desktop/source-observer.cjs';
import { createSourceText, retrySourceText } from '../desktop/source-text-cache.cjs';
import { externalizeInput, hydrateInput } from '../desktop/input-artifact.cjs';
import { boundedMap, modelConcurrency } from '../desktop/bounded-work.cjs';
import { reviewSession } from '../desktop/review-session.cjs';
import { addFlight, clearFlight, flights, findFlight, normalizeFlights } from '../desktop/generation-flights.cjs';
import { createCallLedger } from '../desktop/call-ledger.cjs';
import { controlPageBudget } from '../desktop/control-page-budget.cjs';
import { assertTextRequestsResolved } from '../desktop/text-recovery.cjs';
const roots = [], closers = [];
const model = { id: 'm', modelId: 'test', baseUrl: 'https://example.invalid', protocol: 'openai', concurrency: 3 };
const options = { protocol: SOURCE_PROTOCOL, batchSize: 3 };
const key = materialObservationKey(model, model);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const recognize = async () => ({ text: '离线 OCR 识别结果', engine: 'glm-ocr' });
async function root() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-opt-')); roots.push(dir); return dir; }
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const dir of roots.splice(0)) { if (path.dirname(dir) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('workflow-opt-')) throw Error('Unsafe cleanup'); await fs.rm(dir, { recursive: true, force: true }); }
});
async function sources() {
  const profile = await root(), dir = path.join(profile, 'source'); await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, 'brief.txt'), '准确文案 KEEP-COPY；宽度 1600 毫米。');
  const folders = createFolderReader(profile); closers.push(() => folders.close());
  const first = await folders.grant(dir, 'p1'), second = await folders.grant(dir, 'p2');
  return { profile, dir, folders, first, second, service: createMaterialService(profile, folders) };
}

it('shares verified parsing and pure facts across authorized project folders, with current source bindings and changed-content invalidation', async () => {
  const h = await sources(); let calls = 0;
  const observe = createSourceObserver({ recognize, text: model, vision: model, ask: async () => { calls++; return '准确文案 KEEP-COPY；宽度 1600 毫米。'; } });
  const a = await h.service.analyze(h.first.id, key, observe, undefined, undefined, options);
  const b = await h.service.analyze(h.second.id, key, observe, undefined, undefined, options);
  expect(calls).toBe(1); expect(b.notes[0].folderId).toBe(h.second.id); expect(a.notes[0].folderId).toBe(h.first.id);
  expect(b.notes[0].note).toEqual(a.notes[0].note); expect(b.complete).toBe(true);
  expect((await h.service.status(h.second.id)).files[0].parseReused).toBe(true);
  await fs.writeFile(path.join(h.dir, 'brief.txt'), '宽度改为 1800 毫米。');
  const c = await h.service.analyze(h.second.id, key, observe, undefined, undefined, options);
  expect(calls).toBe(2); expect(c.notes[0].fileSha256).not.toBe(b.notes[0].fileSha256);
  await h.service.analyze(h.second.id, materialObservationKey({ ...model, protocol: 'responses' }, model), observe, undefined, undefined, options);
  expect(calls).toBe(3);
});

it('never promotes legacy project notes into shared pure facts', async () => {
  const h = await sources(); let calls = 0;
  await h.service.analyze(h.first.id, key, async () => '只属于项目一的规则解释');
  const observe = createSourceObserver({ recognize, text: model, ask: async () => { calls++; return '纯资料事实'; } });
  await h.service.analyze(h.first.id, key, observe, undefined, undefined, options);
  const next = await h.service.analyze(h.second.id, key, observe, undefined, undefined, options);
  expect(calls).toBe(1); expect(next.notes[0].note.observation).toBe('纯资料事实');
});

it('coalesces simultaneous cross-project reading instead of making duplicate paid requests', async () => {
  const h = await sources(); let calls = 0;
  const observe = createSourceObserver({ recognize, text: model, ask: async () => { calls++; await new Promise(r => setTimeout(r, 20)); return '事实'; } });
  const results = await Promise.all([h.first, h.second].map(f => h.service.analyze(f.id, key, observe, undefined, undefined, options)));
  expect(calls).toBe(1); expect(results.every(r => r.complete)).toBe(true);
});

it('covers all 68 fragments with 27 calls for 8662 text characters plus 67 images, then zero rereads', async () => {
  const h = await sources(), state = await h.service.prepare(h.first.id), file = state.files[0];
  // Synthetic parser result: same shape as the measured workbook, no API.
  const parsed = { content: 'X'.repeat(8662), images: Array.from({ length: 67 }, (_, i) => ({ name: `page-${i}`, source: png })), warnings: [] };
  const cache = buildMaterialCache(parsed, file);
  Object.assign(file, { fragments: 68, characters: 8662, images: 67, cacheSha256: hash(cache), fragmentSignatures: fragmentSignatures(cache) });
  await atomic(path.join(h.profile, 'material-tasks', h.first.id, file.version + '.json'), cache);
  await atomic(path.join(h.profile, 'material-tasks', h.first.id, 'manifest.json'), state);
  const calls = [];
  const observe = createSourceObserver({ recognize, text: model, vision: model, ask: async (_model, prompt, images) => {
    calls.push(images.length);
    if (images.length < 2) return '已读事实';
    return JSON.stringify({ observations: images.map((_, i) => ({ id: `IMAGE-${i + 1}`, observation: '逐图事实 ' + i })) });
  } });
  const result = await h.service.analyze(h.first.id, key, observe, undefined, undefined, options);
  expect(result.complete).toBe(true); expect(result.notes).toHaveLength(68); expect(result.coverage[0].analyzed).toBe(68);
  expect(calls).toHaveLength(27); expect(calls.filter(n => n === 3)).toHaveLength(22); expect(calls.filter(n => n === 0)).toHaveLength(4);
  await h.service.analyze(h.first.id, key, observe, undefined, undefined, options); expect(calls).toHaveLength(27);
});

it('rejects missing or duplicate image identities without retrying a billed batch', async () => {
  let calls = 0;
  const observe = createSourceObserver({ recognize, text: model, vision: model, ask: async () => { calls++; return JSON.stringify({ observations: [{ id: 'IMAGE-1', observation: 'one' }, { id: 'IMAGE-1', observation: 'duplicate' }] }); } });
  await expect(observe([1, 2].map(i => ({ kind: 'image', locator: String(i), image: { source: png } })))).rejects.toMatchObject({ code: 'SOURCE_BATCH_INCOMPLETE' });
  expect(calls).toBe(1);
});

it('does not cache an invalid batch as complete and permits a later explicit reread', async () => {
  const profile = await root(); let calls = 0;
  const sourceText = createSourceText(profile, { text: async () => { calls++; return calls === 1 ? '{"observations":[]}' : JSON.stringify({ observations: [1, 2].map(i => ({ id: 'IMAGE-' + i, observation: 'fact-' + i })) }); } });
  const observe = createSourceObserver({ recognize, vision: model, ask: (model, prompt, images) => sourceText(model, prompt, images, undefined, undefined, { runId: 'r' }) });
  const batch = [1, 2].map(i => ({ kind: 'image', locator: String(i), image: { source: png } }));
  await expect(observe(batch)).rejects.toMatchObject({ code: 'SOURCE_BATCH_INCOMPLETE' }); expect(calls).toBe(1);
  expect(await observe(batch)).toHaveLength(2); expect(calls).toBe(2);
});

it('persists immutable inputs outside mutable task state and verifies hydration', async () => {
  const dir = await root(), input = { images: [png.repeat(10000)], id: 'p' }, job = { id: 'r', input, status: 'running' };
  const stored = await externalizeInput(dir, job);
  expect(JSON.stringify(stored).length).toBeLessThan(350); expect(stored.input).toBeUndefined();
  expect((await hydrateInput(dir, stored)).input).toEqual(input);
  await fs.writeFile(path.join(dir, stored.inputRef.path), '{}');
  await expect(hydrateInput(dir, stored)).rejects.toThrow('已改变');
});

it('respects provider concurrency, preserves ordering and drains submitted calls before surfacing errors', async () => {
  let active = 0, peak = 0; const started = [], done = [];
  await expect(boundedMap([0, 1, 2, 3, 4], 2, async value => {
    started.push(value); active++; peak = Math.max(peak, active);
    if (value === 0) { active--; throw new Error('stop'); }
    await new Promise(r => setTimeout(r, 20)); active--; done.push(value); return value;
  })).rejects.toThrow('stop');
  expect(peak).toBeLessThanOrEqual(2); expect(started.every(i => i < 2)).toBe(true); expect(active).toBe(0); expect(done).toEqual(started.filter(i => i !== 0));
  expect(await boundedMap([3, 2, 1], 3, async n => { await new Promise(r => setTimeout(r, n)); return n; })).toEqual([3, 2, 1]);
  expect(modelConcurrency({ concurrency: 1 })).toBe(1); expect(modelConcurrency({ concurrency: 8 })).toBe(3);
});

it('keeps separate flights, legacy compatibility and main-process ledger authorization per request', async () => {
  const profile = await root(), rootDir = path.join(profile, 'skill-runs', 'r');
  const a = { assetId: 'a', attemptId: 'a1', callId: 'ca', phase: 'submitting' }, b = { assetId: 'b', attemptId: 'b1', callId: 'cb', phase: 'submitting' };
  const job = { inFlight: a }; normalizeFlights(job); addFlight(job, b);
  expect(findFlight(job, b)).toBe(b); expect(flights(job)).toHaveLength(2);
  await atomic(path.join(rootDir, 'studio-job.json'), job);
  for (const flight of flights(job)) await atomic(path.join(rootDir, 'dispatch', flight.attemptId + '.json'), { callId: flight.callId });
  const ledger = createCallLedger(profile); let calls = 0;
  await Promise.all([a, b].map(f => ledger.run(model, 'image', { ...f, runId: 'r' }, async () => { calls++; return { ok: true, images: [png] }; })));
  await expect(ledger.run(model, 'image', { ...b, runId: 'r' }, async () => { calls++; })).rejects.toThrow('不会重复提交');
  expect(calls).toBe(2); clearFlight(job, a); expect(job.inFlight).toBe(b); clearFlight(job, b); expect(job.inFlight).toBeNull();
});

it('checkpoints parallel independent reviews and reuses completed reports after interruption', async () => {
  const dir = await root(); let fail = true, calls = [], final = 0;
  const run = () => reviewSession({ root: dir, identity: ['same-images', 'independent-reviewer'], assetIds: ['a', 'b', 'c'], concurrency: 2,
    inspectAsset: async aid => { calls.push(aid); if (aid === 'b' && fail) throw Error('outage'); await new Promise(r => setTimeout(r, 5)); return { asset_id: aid }; },
    recordAsset: async () => {}, inspectSet: async () => ({ status: 'pass' }), recordFinal: async () => { final++; } });
  await expect(run()).rejects.toThrow('outage'); expect(final).toBe(0);
  fail = false; await run(); expect(calls.filter(aid => aid === 'a')).toHaveLength(1); expect(calls.filter(aid => aid === 'c')).toHaveLength(1); expect(final).toBe(1);
});

it('keeps source text checkpoints across tasks, refuses unknown replay and honors only an explicit matching retry', async () => {
  const profile = await root(); let calls = 0, fail = true;
  const sourceText = createSourceText(profile, { text: async () => { calls++; if (fail) throw Object.assign(new Error('timeout'), { category: 'provider_timeout' }); return 'facts'; } });
  await expect(sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).rejects.toMatchObject({ category: 'unknown_submit' });
  await expect(sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r2' })).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' });
  expect(calls).toBe(1);
  const name = (await fs.readdir(path.join(profile, 'material-cache-v2', 'text')))[0], saved = await read(path.join(profile, 'material-cache-v2', 'text', name));
  await fs.unlink(path.join(profile, 'material-cache-v2', 'text', name));
  await expect(sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' }); expect(calls).toBe(1);
  await expect(retrySourceText(profile, { runId: 'other', requestId: saved.requestId, key: name.slice(0, -5), authorization: { type: 'user_message' } })).rejects.toThrow('已变化');
  await retrySourceText(profile, { runId: 'r', requestId: saved.requestId, key: name.slice(0, -5), authorization: { type: 'user_message' } });
  fail = false; expect(await sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).toBe('facts');
  await fs.unlink(path.join(profile, 'material-cache-v2', 'text', name));
  expect(await sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).toBe('facts');
  expect(await sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r2' })).toBe('facts'); expect(calls).toBe(2);
  expect((await read(path.join(profile, 'skill-runs', 'r', 'checkpoints', name))).complete).toBe(true);
});

it('allows cancelling a shared-text waiter without cancelling the source request or sending another', async () => {
  const profile = await root(); let release, entered, calls = 0;
  const started = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const sourceText = createSourceText(profile, { text: async () => { calls++; entered(); await gate; return 'facts'; } });
  const first = sourceText(model, 'shared', [], undefined, undefined, { runId: 'r' }); await started;
  const abort = new AbortController(), second = sourceText(model, 'shared', [], abort.signal, undefined, { runId: 'r2' });
  abort.abort(); await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  release(); expect(await first).toBe('facts'); expect(calls).toBe(1);
});

it('recovers a delivered source-text receipt without sending it again after a crash', async () => {
  const profile = await root(); let callId, calls = 0;
  const sourceText = createSourceText(profile, { text: async (_m, _p, _i, _s, _sys, _progress, _saved, trace) => { callId = trace.callId; calls++; throw Object.assign(new Error('lost reply'), { category: 'network' }); } });
  await expect(sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).rejects.toThrow('lost reply');
  await atomic(path.join(profile, 'skill-runs', 'r', 'text-results', callId + '.json'), { requestId: callId, complete: true, text: 'saved receipt' });
  expect(await sourceText(model, 'prompt', [], undefined, undefined, { runId: 'r' })).toBe('saved receipt'); expect(calls).toBe(1);
});

it('sizes control pages by model output budget and role complexity', () => {
  expect(controlPageBudget('source', { maxOutputTokens: 8192 }).items).toBe(10);
  expect(controlPageBudget('prompt_source', { maxOutputTokens: 8192 }).items).toBe(4);
  expect(controlPageBudget('source', { maxOutputTokens: 1024 }).items).toBe(2);
});

it('blocks a changed workflow prompt from bypassing a legacy unknown request until its original receipt exists', async () => {
  const dir = await root(), requestId = 'original-request';
  await atomic(path.join(dir, 'checkpoints', hash('old prompt') + '.json'), { requestState: 'unknown', requestId });
  await expect(assertTextRequestsResolved(dir)).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN', requestId });
  await atomic(path.join(dir, 'text-results', requestId + '.json'), { requestId, complete: true, text: 'actual saved result' });
  await expect(assertTextRequestsResolved(dir)).resolves.toBeUndefined();
});
