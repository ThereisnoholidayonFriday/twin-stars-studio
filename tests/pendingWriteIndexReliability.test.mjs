import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { createPendingWriteIndex, scanPendingFiles } from '../desktop/pending-write-index.cjs';
// Match the production CJS singleton used by the index's event subscription.
const { atomic, pending, hash } = createRequire(import.meta.url)('../desktop/service-storage.cjs');

const dirs = [], indexes = [];
async function root() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-pending-index-')); dirs.push(dir); return dir; }
afterEach(async () => { for (const index of indexes.splice(0)) index.close(); for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
function fakeWatch() {
  const callbacks = new Map();
  const watch = (root, _options, callback) => { callbacks.set(path.resolve(root), callback); const emitter = new EventEmitter(); emitter.close = () => callbacks.delete(path.resolve(root)); return emitter; };
  return { watch, emit: (root, event, file) => callbacks.get(path.resolve(root))?.(event, file) };
}
function index(options = {}) { const value = createPendingWriteIndex(options); indexes.push(value); return value; }
async function journal(file, content = 'result') {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const value = { version: 1, temp: path.basename(file) + '.request.tmp', baseHash: null, contentHash: hash(content), createdAt: new Date().toISOString() };
  await fs.writeFile(file + '.pending-write.json', JSON.stringify(value)); return value;
}
async function until(check) { const until = Date.now() + 2500; while (!await check()) { if (Date.now() >= until) throw new Error('watch event timed out'); await new Promise(resolve => setTimeout(resolve, 10)); } }

it('reuses the initial scan and updates only local atomic targets', async () => {
  const dir = await root(), changes = fakeWatch(), subject = index({ watch: changes.watch });
  expect(await subject.list(dir)).toEqual([]);
  for (let iteration = 0; iteration < 10; iteration++) { await atomic(path.join(dir, 'job.json'), { iteration }); expect(await subject.list(dir)).toEqual([]); }
  expect(subject.stats()).toMatchObject({ scans: 1, incrementalReads: 10 });
  await subject.list(dir); expect(subject.stats().cacheHits).toBe(1);
});
it('coalesces simultaneous initial and fresh reads for one root', async () => {
  const dir = await root(), changes = fakeWatch(); let release, scans = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const subject = index({ watch: changes.watch, scan: async root => { scans++; await gate; return scanPendingFiles(root); } });
  const reads = Array.from({ length: 10 }, (_, i) => subject.list(dir, { fresh: i % 2 === 0 }));
  release(); const results = await Promise.all(reads);
  expect(results.every(value => value === results[0])).toBe(true); expect(scans).toBe(1); expect(subject.stats().mergedReads).toBe(9);
  await subject.list(dir, { fresh: true }); expect(scans).toBe(2);
});
it('overlays a newly created pending journal on an older in-flight scan', async () => {
  const dir = await root(), changes = fakeWatch(), file = path.join(dir, 'late.json'); let release, scanned;
  const captured = new Promise(resolve => { scanned = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const subject = index({ watch: changes.watch, scan: async root => { const rows = await scanPendingFiles(root); scanned(); await gate; return rows; } });
  const result = subject.list(dir); await captured;
  await journal(file); subject.invalidate(file); release();
  expect(await result).toMatchObject([{ file, contentHash: hash('result') }]);
  expect(await subject.list(dir)).toMatchObject([{ file }]); expect(subject.stats().scans).toBe(1);
});
it('does not let a stale incremental inspection override a later recovery removal', async () => {
  const dir = await root(), changes = fakeWatch(), file = path.join(dir, 'recover.json'); let release, captured, wait = false;
  const started = new Promise(resolve => { captured = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const subject = index({ watch: changes.watch, inspect: async target => { const row = await pending(target); if (wait) { wait = false; captured(); await gate; } return row; } });
  await journal(file); await subject.list(dir);
  wait = true; subject.invalidate(file); const updating = subject.list(dir); await started;
  await fs.unlink(file + '.pending-write.json'); subject.invalidate(file); release();
  expect(await updating).toEqual([]); expect(subject.stats().scans).toBe(1);
});
it('detects external worker journal creation and removal through a real recursive watcher', async () => {
  const dir = await root(), subject = index(), file = path.join(dir, 'external.json');
  await subject.list(dir); await journal(file);
  await until(async () => (await subject.list(dir)).some(row => row.file === file && !row.invalid));
  await fs.unlink(file + '.pending-write.json');
  await until(async () => (await subject.list(dir)).length === 0);
  expect(subject.stats().watcherEvents).toBeGreaterThan(0); expect(subject.stats().scans).toBe(1);
});
it('reconciles newly added and removed directory subtrees without rescanning the root', async () => {
  const dir = await root(), changes = fakeWatch(), calls = [];
  const subject = index({ watch: changes.watch, scan: async root => { calls.push(root); return scanPendingFiles(root); } });
  await subject.list(dir); const subtree = path.join(dir, 'worker'), file = path.join(subtree, 'unknown.json');
  await journal(file); changes.emit(dir, 'rename', 'worker');
  expect(await subject.list(dir)).toMatchObject([{ file }]); expect(calls).toEqual([dir, subtree]);
  await fs.rm(subtree, { recursive: true, force: true }); changes.emit(dir, 'rename', 'worker');
  expect(await subject.list(dir)).toEqual([]); expect(calls).toEqual([dir, subtree]);
});
it('isolates changed paths and malformed journals until the caller filters its actual dependencies', async () => {
  const first = await root(), other = await root(), changes = fakeWatch(), subject = index({ watch: changes.watch });
  await subject.list(first); await subject.list(other);
  const own = path.join(first, 'own.json'), unrelated = path.join(other, 'unrelated.json');
  await journal(own); subject.invalidate(own);
  await fs.writeFile(unrelated + '.pending-write.json', '{'); subject.invalidate(unrelated);
  const before = subject.stats().incrementalReads;
  expect(await subject.list(first)).toMatchObject([{ file: own }]);
  expect(subject.stats().incrementalReads - before).toBe(1);
  const otherRows = await subject.list(other);
  expect(otherRows).toMatchObject([{ file: unrelated, invalid: true, code: 'RECOVERY_INVALID' }]);
  expect(otherRows.filter(row => row.file === own)).toEqual([]); expect(subject.stats().scans).toBe(2);
  subject.invalidate(first + '-unrelated/file.json'); await subject.list(first);
  expect(subject.stats().incrementalReads).toBe(before + 2);
});
it('binds an indexed journal to its actual path despite a forged file field', async () => {
  const dir = await root(), file = path.join(dir, 'actual.json');
  const value = await journal(file);
  await fs.writeFile(file + '.pending-write.json', JSON.stringify({ ...value, file: path.join(dir, 'unrelated.json') }));
  expect(await index({ watch: fakeWatch().watch }).list(dir)).toMatchObject([{ file }]);
});
it('fresh=true and TTL recover an intentionally missed watcher notification', async () => {
  const dir = await root(), changes = fakeWatch(); let clock = 100;
  const subject = index({ watch: changes.watch, now: () => clock, maxAge: 1000 }), file = path.join(dir, 'missed.json');
  await subject.list(dir); await journal(file);
  expect(await subject.list(dir)).toEqual([]);
  expect(await subject.list(dir, { fresh: true })).toMatchObject([{ file }]);
  await fs.unlink(file + '.pending-write.json'); clock += 1001;
  expect(await subject.list(dir)).toEqual([]); expect(subject.stats().scans).toBe(3);
});
it('unknown watcher events force a fresh inventory and temporary/escaping paths do not invalidate it', async () => {
  const dir = await root(), changes = fakeWatch(), subject = index({ watch: changes.watch });
  await subject.list(dir);
  changes.emit(dir, 'rename', '../outside.pending-write.json'); changes.emit(dir, 'change', 'file.random.tmp'); await subject.list(dir);
  expect(subject.stats()).toMatchObject({ scans: 1, incrementalReads: 0 });
  await journal(path.join(dir, 'current.json')); changes.emit(dir, 'rename', null);
  expect(await subject.list(dir)).toHaveLength(1); expect(subject.stats().scans).toBe(2);
});
it('does not publish an empty inventory when scanning fails and retries the scan next time', async () => {
  const dir = await root(), changes = fakeWatch(); let fail = true;
  const subject = index({ watch: changes.watch, scan: async root => { if (fail) { fail = false; throw Object.assign(new Error('disk unavailable'), { code: 'EIO' }); } return scanPendingFiles(root); } });
  await expect(subject.list(dir)).rejects.toThrow('disk unavailable'); await journal(path.join(dir, 'required.json'));
  expect(await subject.list(dir)).toHaveLength(1); expect(subject.stats().scans).toBe(2);
});
it('upgrades an in-flight incremental read to a fresh scan when a mutation gate requests it', async () => {
  const dir = await root(), changes = fakeWatch(), file = path.join(dir, 'current.json'), late = path.join(dir, 'missed.json');
  let release, entered, hold = false;
  const started = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const subject = index({ watch: changes.watch, inspect: async target => { const row = await pending(target); if (hold) { hold = false; entered(); await gate; } return row; } });
  await subject.list(dir); await journal(file); subject.invalidate(file); hold = true;
  const display = subject.list(dir); await started; await journal(late);
  const fresh = subject.list(dir, { fresh: true }); release();
  expect((await display).map(row => row.file).sort()).toEqual([file, late].sort());
  expect(await fresh).toHaveLength(2); expect(subject.stats().scans).toBe(2);
});
it('keeps mutations bounded instead of returning stale success during continuous journal churn', async () => {
  const dir = await root(), changes = fakeWatch(), file = path.join(dir, 'moving.json'); let churn = false, subject;
  subject = index({ watch: changes.watch, inspect: async target => { if (churn) subject.invalidate(target); return pending(target); } });
  await subject.list(dir); await journal(file); churn = true; subject.invalidate(file);
  await expect(subject.list(dir)).rejects.toMatchObject({ code: 'STORAGE_INDEX_BUSY', category: 'storage' });
  churn = false; expect(await subject.list(dir)).toHaveLength(1);
});
