import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { createAgentRpc } from '../desktop/agent-rpc.cjs';
import { hash, read } from '../desktop/service-storage.cjs';

const directories = [], readers = [], releases = [], tasks = [];
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  releases.push(() => resolve());
  return { promise, resolve };
}
function track(promise) { tasks.push(promise); promise.catch(() => {}); return promise; }
afterEach(async () => {
  releases.splice(0).forEach(release => release());
  await Promise.allSettled(tasks.splice(0));
  for (const reader of readers.splice(0)) await reader.close();
  for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true });
});
async function fixture() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-analysis-queue-'));
  directories.push(profile);
  const input = path.join(profile, 'input'); await fs.mkdir(input);
  await fs.writeFile(path.join(input, 'parts.txt'), 'x'.repeat(12000) + 'FINAL-FACT');
  const folders = createFolderReader(profile); readers.push(folders);
  const linked = await folders.grant(input);
  return { profile, folders, linked, service: createMaterialService(profile, folders) };
}

it('serializes the same notes file before scanning and preserves both callers results after a late timeout', async () => {
  const h = await fixture(), entered = deferred(), release = deferred(), queued = deferred();
  const firstCalls = [], secondCalls = []; let secondResolves = 0;
  const first = track(h.service.analyze(h.linked.id, 'same-model', async fragment => {
    firstCalls.push(fragment.locator);
    if (firstCalls.length === 1) { entered.resolve(); await release.promise; return 'first saved observation'; }
    throw Object.assign(new Error('HTTP 524'), { httpStatus: 524, category: 'provider_timeout' });
  }));
  await entered.promise;
  // Production chat and the worker RPC use one main-process instance. A second
  // in-process instance for that profile must also wait for the same notes path.
  const other = createMaterialService(path.join(h.profile, '.'), { resolve: (...args) => { secondResolves++; return h.folders.resolve(...args); } });
  const second = track(other.analyze(h.linked.id, 'same-model', async fragment => { secondCalls.push(fragment.locator); return 'final saved observation'; }, undefined, (_label, progress) => {
    if (progress.queued) queued.resolve();
  }));
  await queued.promise;
  expect(secondResolves).toBe(0); expect(secondCalls).toEqual([]);
  release.resolve();
  const [incomplete, complete] = await Promise.all([first, second]);
  expect(incomplete.analysisStopped).toMatchObject({ httpStatus: 524 });
  expect(firstCalls).toHaveLength(2);
  expect(secondCalls).toEqual(['parts.txt 字符 12001–12010']);
  expect(complete.complete).toBe(true);
  expect(complete.notes.map(row => row.note)).toEqual(['first saved observation', 'final saved observation']);
  const disk = await read(path.join(h.profile, 'material-tasks', h.linked.id, 'notes-' + hash('same-model') + '.json'));
  expect(Object.values(disk)).toEqual(['first saved observation', 'final saved observation']);
  const restored = createMaterialService(h.profile, h.folders);
  expect((await restored.analyze(h.linked.id, 'same-model', () => { throw new Error('Completed observations must be cached'); })).complete).toBe(true);
});

it.each(['model', 'profile'])('allows a different %s to analyze while another notes file is busy', async difference => {
  const h = await fixture(), entered = deferred(), release = deferred();
  const first = track(h.service.analyze(h.linked.id, 'first', async fragment => { entered.resolve(); await release.promise; return fragment.text; }));
  await entered.promise;
  const other = difference === 'profile' ? createMaterialService(path.join(h.profile, 'other-profile'), h.folders) : h.service;
  const result = await other.analyze(h.linked.id, difference === 'model' ? 'second' : 'first', fragment => fragment.text);
  expect(result.complete).toBe(true); expect(result.notes).toHaveLength(2);
  release.resolve(); await first;
});

it('aborts a queued reader immediately without releasing the active reader or losing later queued work', async () => {
  const h = await fixture(), entered = deferred(), release = deferred(), queued = deferred();
  const first = track(h.service.analyze(h.linked.id, 'same', async fragment => { entered.resolve(); await release.promise; return fragment.text; }));
  await entered.promise;
  const abort = new AbortController(); let cancelledCalls = 0, lastCalls = 0;
  const cancelled = track(h.service.analyze(h.linked.id, 'same', () => { cancelledCalls++; return 'must not run'; }, abort.signal, (_label, progress) => {
    if (progress.queued) queued.resolve();
  }));
  await queued.promise;
  const last = track(h.service.analyze(h.linked.id, 'same', () => { lastCalls++; return 'must be cached'; }));
  abort.abort(); await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancelledCalls).toBe(0); expect(lastCalls).toBe(0);
  release.resolve();
  expect((await first).complete).toBe(true); expect((await last).complete).toBe(true);
  expect(cancelledCalls).toBe(0); expect(lastCalls).toBe(0);
});

it('lets an RPC progress callback pause a queued runner before the active model finishes', async () => {
  const h = await fixture(), entered = deferred(), release = deferred(), queued = deferred();
  const first = track(h.service.analyze(h.linked.id, 'same', async fragment => { entered.resolve(); await release.promise; return fragment.text; }));
  await entered.promise;
  let paused = false, calls = 0, checks = 0, mainRpc, workerRpc;
  mainRpc = createAgentRpc(message => queueMicrotask(() => workerRpc.receive(message)));
  workerRpc = createAgentRpc(message => queueMicrotask(() => mainRpc.receive(message)), { progress: async (_label, reading) => {
    if (reading.queued) { checks++; queued.resolve(); }
    if (paused) throw Object.assign(new Error('STUDIO_PAUSED'), { code: 'PAUSED' });
  } });
  try {
    const waiting = track(h.service.analyze(h.linked.id, 'same', () => { calls++; return 'must not run'; }, undefined, (...args) => mainRpc.call('progress', args)));
    await queued.promise; paused = true;
    await expect(waiting).rejects.toMatchObject({ code: 'PAUSED' });
    expect(checks).toBeGreaterThanOrEqual(2); expect(calls).toBe(0);
    release.resolve(); await first;
    expect((await h.service.analyze(h.linked.id, 'same', () => { calls++; return 'must be cached'; })).complete).toBe(true);
    expect(calls).toBe(0);
  } finally { mainRpc.close(); workerRpc.close(); }
});

it('waits for an outstanding RPC pause check even when the active reader finishes first', async () => {
  const h = await fixture(), entered = deferred(), release = deferred(), checking = deferred(), reply = deferred();
  const first = track(h.service.analyze(h.linked.id, 'same', async fragment => { entered.resolve(); await release.promise; return fragment.text; }));
  await entered.promise;
  let resolves = 0, calls = 0, mainRpc, workerRpc;
  const other = createMaterialService(h.profile, { resolve: (...args) => { resolves++; return h.folders.resolve(...args); } });
  mainRpc = createAgentRpc(message => queueMicrotask(() => workerRpc.receive(message)));
  workerRpc = createAgentRpc(message => queueMicrotask(() => mainRpc.receive(message)), { progress: async (_label, reading) => {
    if (reading.queued) { checking.resolve(); await reply.promise; throw Object.assign(new Error('STUDIO_PAUSED'), { code: 'PAUSED' }); }
  } });
  try {
    const waiting = track(other.analyze(h.linked.id, 'same', () => { calls++; return 'must not run'; }, undefined, (...args) => mainRpc.call('progress', args)));
    await checking.promise;
    release.resolve(); await first;
    expect(resolves).toBe(0); expect(calls).toBe(0);
    reply.resolve();
    await expect(waiting).rejects.toMatchObject({ code: 'PAUSED' });
    expect(resolves).toBe(0); expect(calls).toBe(0);
    expect((await other.analyze(h.linked.id, 'same', () => { calls++; return 'must be cached'; })).complete).toBe(true);
    expect(calls).toBe(0);
  } finally { mainRpc.close(); workerRpc.close(); }
});
