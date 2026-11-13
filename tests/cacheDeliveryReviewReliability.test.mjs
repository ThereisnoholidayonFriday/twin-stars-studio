import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { createSourceText, retrySourceText, listSourceDependencies, recoverDeadSourceLock } from '../desktop/source-text-cache.cjs';
import { createDeliveryPackage } from '../desktop/delivery-package.cjs';
import { inspectReviewImageBatches } from '../desktop/review-image-batches.cjs';
import { atomic, read, hash } from '../desktop/service-storage.cjs';

const dirs = [];
async function root() { const value = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-cache-review-')); dirs.push(value); return value; }
afterEach(async () => { for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
const model = { id: 'offline', modelId: 'offline', baseUrl: 'https://offline.invalid', protocol: 'openai' };

it('recovers a real exited-process source lock without removing receipts or replaying a model', async () => {
  const profile = await root(), key = hash('dead lock'), lock = path.join(profile, 'material-cache-v2', 'text', key + '.lock');
  const pid = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true, stdio: 'ignore' });
    child.on('error', reject); child.on('exit', code => code === 0 ? resolve(child.pid) : reject(new Error('child failed')));
  });
  await atomic(lock, { pid, nonce: crypto.randomUUID(), createdAt: new Date().toISOString() });
  await atomic(path.join(profile, 'material-cache-v2', 'text', key + '.json'), { requestState: 'unknown', requestId: 'preserved' });
  expect(await recoverDeadSourceLock(profile, key)).toBe(true);
  expect(await read(lock)).toBeNull();
  expect(await read(path.join(profile, 'material-cache-v2', 'text', key + '.json'))).toMatchObject({ requestState: 'unknown', requestId: 'preserved' });
});
it('never steals live, EPERM, missing-PID or replaced-nonce locks', async () => {
  const profile = await root(), key = hash('locked'), lock = path.join(profile, 'material-cache-v2', 'text', key + '.lock');
  const record = { pid: process.pid, nonce: crypto.randomUUID(), createdAt: new Date().toISOString() };
  await atomic(lock, record); expect(await recoverDeadSourceLock(profile, key)).toBe(false);
  expect(await recoverDeadSourceLock(profile, key, () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); })).toBe(false);
  await atomic(lock, { nonce: record.nonce, createdAt: record.createdAt });
  expect(await recoverDeadSourceLock(profile, key, () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); })).toBe(false);
  await atomic(lock, record);
  const replacement = { ...record, nonce: crypto.randomUUID() };
  expect(await recoverDeadSourceLock(profile, key, async () => { await atomic(lock, replacement); throw Object.assign(new Error('gone'), { code: 'ESRCH' }); })).toBe(false);
  expect(await read(lock)).toEqual(replacement);
});

it('persists B dependency on A unknown, exposes owner project and refuses B retry without a second call', async () => {
  const profile = await root(); let calls = 0;
  const changes = [];
  const source = createSourceText(profile, { text: async () => { calls++; throw Object.assign(new Error('offline timeout'), { category: 'network' }); } }, { onDependencyChange: record => changes.push(record) });
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'A', projectId: 'project-A' })).rejects.toMatchObject({ ownerRunId: 'A', ownerProjectId: 'project-A', category: 'unknown_submit' });
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'B', projectId: 'project-B' })).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN', ownerRunId: 'A', ownerProjectId: 'project-A', consumerRunId: 'B', recoveryOwnerOnly: true });
  const [dependency] = await listSourceDependencies(profile, 'B');
  expect(dependency).toMatchObject({ consumerProjectId: 'project-B', ownerRunId: 'A', ownerProjectId: 'project-A', state: 'unknown' });
  expect(await read(path.join(profile, 'skill-runs', 'B', 'checkpoints', dependency.sourceTextKey + '.json'))).toBeNull();
  await expect(retrySourceText(profile, { runId: 'B', key: dependency.sourceTextKey, requestId: dependency.requestId, authorization: { type: 'user_message' } })).rejects.toMatchObject({ code: 'SOURCE_RECOVERY_OWNER_REQUIRED', ownerRunId: 'A' });
  expect(calls).toBe(1);
  expect(changes.some(record => record.consumerRunId === 'B' && record.state === 'unknown')).toBe(true);
  // A profile copy missing derived cache still follows B's owner receipt.
  await fs.unlink(path.join(profile, 'material-cache-v2', 'text', dependency.sourceTextKey + '.json'));
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'B' })).rejects.toMatchObject({ ownerRunId: 'A' });
  expect(calls).toBe(1);
});

it('allows exactly one owner authorization, cannot consume it from B, and notifies consumers after A completes', async () => {
  const profile = await root(); let calls = 0;
  const source = createSourceText(profile, { text: async () => { if (++calls === 1) throw Object.assign(new Error('offline timeout'), { category: 'network' }); return 'committed facts'; } });
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'A' })).rejects.toThrow('offline timeout');
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'B' })).rejects.toThrow('所属任务 A');
  const [dependency] = await listSourceDependencies(profile, 'B');
  const retry = { runId: 'A', key: dependency.sourceTextKey, requestId: dependency.requestId, authorization: { type: 'user_message' } };
  const responses = await Promise.allSettled([retrySourceText(profile, retry), retrySourceText(profile, retry)]);
  expect(responses.filter(row => row.status === 'fulfilled')).toHaveLength(1);
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'B' })).rejects.toMatchObject({ ownerRunId: 'A' });
  expect(calls).toBe(1);
  expect(await source(model, 'same', [], undefined, undefined, { runId: 'A' })).toBe('committed facts');
  expect((await listSourceDependencies(profile, 'B'))[0]).toMatchObject({ ownerRunId: 'A', state: 'completed' });
  expect(await source(model, 'same', [], undefined, undefined, { runId: 'B' })).toBe('committed facts');
  expect(calls).toBe(2);
});

it('records a waiting consumer even when the active owner request fails, across separate adapters', async () => {
  const profile = await root(); let release, entered, calls = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const models = { text: async () => { calls++; entered(); await gate; throw Object.assign(new Error('lost reply'), { category: 'network' }); } };
  const sourceA = createSourceText(profile, models), sourceB = createSourceText(profile, models);
  const first = sourceA(model, 'same', [], undefined, undefined, { runId: 'A', projectId: 'project-A' });
  const firstResult = first.catch(error => error);
  await started;
  const second = sourceB(model, 'same', [], undefined, undefined, { runId: 'B' });
  const secondResult = second.catch(error => error);
  release();
  expect(await firstResult).toMatchObject({ category: 'unknown_submit' });
  expect(await secondResult).toMatchObject({ ownerRunId: 'A', consumerRunId: 'B', code: 'TEXT_RESULT_UNKNOWN' });
  expect(calls).toBe(1);
  expect((await listSourceDependencies(profile, 'B'))[0]).toMatchObject({ state: 'unknown', ownerRunId: 'A' });
});

it('uses a persisted owner receipt to complete all dependencies without retrying the model', async () => {
  const profile = await root(); let calls = 0;
  const source = createSourceText(profile, { text: async () => { calls++; throw Object.assign(new Error('offline timeout'), { category: 'network' }); } });
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'A' })).rejects.toThrow();
  await expect(source(model, 'same', [], undefined, undefined, { runId: 'B' })).rejects.toThrow();
  const [dependency] = await listSourceDependencies(profile, 'B');
  await atomic(path.join(profile, 'skill-runs', 'A', 'text-results', dependency.requestId + '.json'), { complete: true, requestId: dependency.requestId, text: 'actual receipt' });
  await expect(retrySourceText(profile, { runId: 'A', key: dependency.sourceTextKey, requestId: dependency.requestId, authorization: { type: 'user_message' } })).rejects.toMatchObject({ code: 'SOURCE_RECEIPT_AVAILABLE' });
  expect(await source(model, 'same', [], undefined, undefined, { runId: 'B' })).toBe('actual receipt');
  expect((await listSourceDependencies(profile, 'B'))[0].state).toBe('completed');
  expect(calls).toBe(1);
});

async function delivery() {
  const profile = await root();
  const write = async (file, value) => { const bytes = typeof value === 'string' ? value : JSON.stringify(value); await fs.mkdir(path.dirname(path.join(profile, file)), { recursive: true }); await fs.writeFile(path.join(profile, file), bytes); return { path: file, sha256: hash(bytes) }; };
  const image = await write('outputs/r2/A.png', 'current pixels');
  const approval = { valid: true, scope_hash: 'scope', asset_ids: ['A'] };
  const manifest = { status: 'partial', assets: [{ asset_id: 'A', ...image }], approval };
  const state = { state: 'qa_active', approvals: { production: approval }, attempts: [{ asset_id: 'A', attempt_id: 'a2', image, producer_id: 'creator' }], selected_candidates: { A: 'a2' }, reviews: { A: { passed: true, attempt_id: 'a2', image, reviewer_id: 'reviewer' } } };
  state.partial_delivery = await write('outputs/partial-r2/delivery_manifest.json', manifest);
  const packages = createDeliveryPackage({ snapshot: async () => ({ state }), root: () => profile });
  return { profile, write, manifest, state, packages };
}
it.each(['missing', 'invalid-json', 'bad-hash'])('does not let %s historical r1 block valid r2', async mode => {
  const { profile, write, manifest, state, packages } = await delivery();
  state.delivery = await write('outputs/r1/delivery_manifest.json', { ...manifest, status: 'complete', assets: [{ ...manifest.assets[0], path: 'outputs/r1/A.png' }] });
  if (mode === 'missing') await fs.unlink(path.join(profile, state.delivery.path));
  if (mode === 'invalid-json') await fs.writeFile(path.join(profile, state.delivery.path), '{');
  if (mode === 'bad-hash') await fs.writeFile(path.join(profile, state.delivery.path), JSON.stringify({ ...manifest, assets: [{ ...manifest.assets[0], path: 'outputs/r999999/A.png' }] }));
  const result = await packages.inspect('r');
  expect(result.binding).toEqual(state.partial_delivery);
  expect(result.historicalIssues).toHaveLength(1);
  expect((await packages.summary('r')).stale).toBe(false);
});
it.each(['revisioned', 'legacy-root'])('blocks damaged newest %s rather than falling back to valid older delivery', async type => {
  const { profile, write, manifest, state, packages } = await delivery();
  state.delivery = await write(type === 'revisioned' ? 'outputs/r3/delivery_manifest.json' : 'outputs/delivery_manifest.json', { ...manifest, status: 'complete' });
  state.state = 'complete';
  await fs.writeFile(path.join(profile, state.delivery.path), '{');
  await expect(packages.inspect('r')).rejects.toThrow();
  expect((await packages.summary('r')).stale).toBe(true);
});
it('keeps broken revisionless historical complete separate from a newer partial', async () => {
  const { profile, write, manifest, state, packages } = await delivery();
  state.delivery = await write('outputs/delivery_manifest.json', { ...manifest, status: 'complete' });
  await fs.unlink(path.join(profile, state.delivery.path));
  const result = await packages.inspect('r');
  expect(result.binding).toEqual(state.partial_delivery);
  expect(result.historicalIssues).toHaveLength(1);
});

async function reviewFixture(count) {
  const bytes = await sharp({ create: { width: 1024, height: 768, channels: 3, background: '#9ba5a9' } }).png().toBuffer();
  return { bytes, assets: Array.from({ length: count }, (_, index) => ({ asset_id: 'A-' + index, direction_id: 'D' + (index % 3 + 1), attempt_id: 'attempt-' + index, image: { path: 'A.png', sha256: hash(bytes) } })) };
}
it.each([20, 50, 100])('limits %i image review to four original images in memory and gives final reviewer all contact sheets', async count => {
  const { bytes, assets } = await reviewFixture(count); let loads = 0, calls = 0;
  const retainedArrays = [], metrics = [];
  const result = await inspectReviewImageBatches({ root: 'unused', assets, loadImage: async () => { loads++; return bytes; }, onMetrics: row => metrics.push(row),
    inspectBatch: async (images, batch, offset) => { calls++; expect(loads).toBe(offset + batch.length); expect(images.length).toBeLessThanOrEqual(4); retainedArrays.push(images); return 'observed ' + batch.map(asset => asset.asset_id).join(','); },
    inspectOverview: async (images, evidence) => {
      expect(images).toHaveLength(Math.ceil(count / 36));
      expect(evidence.contactSheets.flatMap(sheet => sheet.asset_ids)).toEqual(assets.map(asset => asset.asset_id));
      expect(evidence.imageBindings.map(binding => binding.sha256)).toEqual(assets.map(asset => asset.image.sha256));
      expect(evidence.limitations).toContain('准确文字');
      for (const image of images) { const metadata = await sharp(Buffer.from(image.split(',')[1], 'base64')).metadata(); expect(metadata.width * metadata.height).toBeLessThanOrEqual(1440 * 1272); }
      retainedArrays.push(images); return { status: 'reviewed-with-images' };
    } });
  expect(calls).toBe(Math.ceil(count / 4)); expect(result.metrics.peakOriginalImages).toBe(4);
  expect(metrics.filter(row => row.phase === 'released')).toHaveLength(Math.ceil(count / 4));
  expect(retainedArrays.every(array => array.length === 0)).toBe(true);
  expect(result.result.status).toBe('reviewed-with-images');
}, 30000);

it('cancels after the current batch and resumes with persisted observations without another paid batch', async () => {
  const { bytes, assets } = await reviewFixture(20), abort = new AbortController(), cache = new Map(); let calls = 0, overviews = 0;
  const options = { root: 'unused', assets, loadImage: async () => bytes,
    observe: async (key, work) => { if (!cache.has(key)) cache.set(key, await work()); return cache.get(key); },
    inspectBatch: async () => { if (++calls === 1) abort.abort(); return 'actual saved observation'; },
    inspectOverview: async () => { overviews++; return { status: 'reviewed' }; } };
  await expect(inspectReviewImageBatches({ ...options, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(calls).toBe(1); expect(overviews).toBe(0);
  await inspectReviewImageBatches(options);
  expect(calls).toBe(5); expect(overviews).toBe(1);
});
it('rejects changed bytes and never sends the altered batch or a text-only overview', async () => {
  const { bytes, assets } = await reviewFixture(20); let loads = 0, calls = 0;
  await expect(inspectReviewImageBatches({ root: 'unused', assets, loadImage: async () => ++loads === 6 ? Buffer.from('different') : bytes,
    inspectBatch: async () => { calls++; return 'observed'; }, inspectOverview: async () => { throw new Error('must not run'); } })).rejects.toThrow('终检图片版本已改变');
  expect(calls).toBe(1); expect(loads).toBe(6);
});
it('rejects excessive visual scope or oversized originals before any model review', async () => {
  const { bytes, assets } = await reviewFixture(145); let calls = 0;
  const callbacks = { root: 'unused', loadImage: async () => bytes, inspectBatch: async () => { calls++; }, inspectOverview: async () => { calls++; } };
  await expect(inspectReviewImageBatches({ ...callbacks, assets })).rejects.toMatchObject({ code: 'REVIEW_VISUAL_SCOPE_LIMIT' });
  await expect(inspectReviewImageBatches({ ...callbacks, assets: assets.slice(0, 1), maxImageBytes: 1 })).rejects.toMatchObject({ code: 'REVIEW_IMAGE_TOO_LARGE' });
  expect(calls).toBe(0);
});
