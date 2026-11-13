// Synthetic local filesystem benchmark; no user profile or model services.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createPendingWriteIndex, scanPendingFiles } = require('../desktop/pending-write-index.cjs');
const { atomic, hash } = require('../desktop/service-storage.cjs');
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)];
const summarize = values => ({ samples: values.length, p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95), maxMs: Math.max(...values) });
async function measure(count, work) { const values = []; for (let index = 0; index < count; index++) { const start = performance.now(); await work(index); values.push(Number((performance.now() - start).toFixed(3))); } return summarize(values); }
(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-pending-benchmark-'));
  const index = createPendingWriteIndex({ maxAge: 30000 });
  try {
    const files = Array.from({ length: 1000 }, (_, n) => path.join(root, 'part-' + Math.floor(n / 50), 'file-' + n + '.json'));
    for (let start = 0; start < files.length; start += 50) await Promise.all(files.slice(start, start + 50).map(async file => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, '{}'); }));
    for (let n = 0; n < files.length; n += 10) await fs.writeFile(files[n] + '.pending-write.json', JSON.stringify({ version: 1, temp: path.basename(files[n]) + '.request.tmp', baseHash: hash('{}'), contentHash: hash('new'), createdAt: new Date().toISOString() }));
    const baseline = await measure(40, async () => { if ((await scanPendingFiles(root)).length !== 100) throw new Error('baseline lost pending row'); });
    const initial = await measure(1, async () => { if ((await index.list(root)).length !== 100) throw new Error('initial index lost row'); });
    const cached = await measure(150, async () => { if ((await index.list(root)).length !== 100) throw new Error('cached index lost row'); });
    const incrementalSamples = [];
    for (let n = 0; n < 80; n++) {
      await atomic(files[901 + n % 9], { iteration: n });
      const start = performance.now();
      if ((await index.list(root)).length !== 100) throw new Error('incremental index lost unrelated pending row');
      incrementalSamples.push(Number((performance.now() - start).toFixed(3)));
    }
    const beforeFresh = index.stats();
    const fresh = await measure(20, async () => { if ((await index.list(root, { fresh: true })).length !== 100) throw new Error('fresh index lost row'); });
    const beforeMerged = index.stats();
    index.invalidate(root);
    await Promise.all(Array.from({ length: 10 }, () => index.list(root)));
    const afterMerged = index.stats();
    if (afterMerged.scans - beforeMerged.scans !== 1) throw new Error('concurrent reads did not merge');
    const result = { fixture: { ordinaryFiles: 1000, pendingJournals: 100, directories: 20 },
      baselineFullScan: baseline, initialIndex: initial, cachedReads: cached, incrementalReadsAfterAtomic: summarize(incrementalSamples), freshReads: fresh,
      beforeFresh, finalStats: afterMerged, concurrentGet: { requested: 10, fullScans: afterMerged.scans - beforeMerged.scans, merged: afterMerged.mergedReads - beforeMerged.mergedReads },
      modelCalls: 0, note: 'Only get/list latency is measured after each atomic write; filesystem writes are not timed as reads. Machine/load-specific observations, not a universal latency guarantee.' };
    const file = path.resolve(process.argv[2] || 'build-cache/cache-review-reliability-20261113/pending-index-benchmark.json');
    await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ file, ...result }, null, 2));
  } finally {
    index.close();
    if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('studio-pending-benchmark-')) throw new Error('Unsafe benchmark cleanup');
    await fs.rm(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
