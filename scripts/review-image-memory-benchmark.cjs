// Offline synthetic-image memory benchmark. No provider calls or user data.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const sharp = require('sharp');
const { inspectReviewImageBatches } = require('../desktop/review-image-batches.cjs');
const { hash } = require('../desktop/service-storage.cjs');

async function run(count) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-review-memory-'));
  try {
    let raw = crypto.randomBytes(1536 * 1024 * 3);
    let png = await sharp(raw, { raw: { width: 1536, height: 1024, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
    const digest = hash(png), sourceBytes = png.length;
    await fs.writeFile(path.join(root, 'fixture.png'), png);
    raw = null; png = null; global.gc?.();
    const start = performance.now(), baselineRss = process.memoryUsage().rss;
    let peakRss = baselineRss, calls = 0;
    const timer = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 10);
    try {
      const result = await inspectReviewImageBatches({ root,
        assets: Array.from({ length: count }, (_, index) => ({ asset_id: 'OFFLINE-' + index, direction_id: 'D' + (index % 3 + 1), image: { path: 'fixture.png', sha256: digest } })),
        onMetrics: () => { peakRss = Math.max(peakRss, process.memoryUsage().rss); },
        inspectBatch: async images => { calls++; if (images.length > 4) throw new Error('Unbounded originals'); return 'Synthetic callback; no commercial QA claim'; },
        inspectOverview: async (images, evidence) => { calls++; if (evidence.contactSheets.flatMap(sheet => sheet.asset_ids).length !== count) throw new Error('Missing contact coverage'); return { contactImages: images.length }; },
      });
      return { count, sourceBytes, durationMs: Math.round(performance.now() - start), baselineRss, peakRss, rssIncrease: peakRss - baselineRss,
        modelCalls: 0, mockReviewerCallbacks: calls, ...result.metrics, contactImageCount: result.result.contactImages };
    } finally { clearInterval(timer); }
  } finally {
    // Only the directory created by this invocation may be removed.
    if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('studio-review-memory-')) throw new Error('Unsafe test directory');
    await fs.rm(root, { recursive: true, force: true });
  }
}
async function child(count) {
  return new Promise((resolve, reject) => {
    const processChild = spawn(process.execPath, ['--expose-gc', __filename, '--count', String(count)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', error = '';
    processChild.stdout.on('data', chunk => { output += chunk; }); processChild.stderr.on('data', chunk => { error += chunk; });
    processChild.on('error', reject);
    processChild.on('exit', code => { if (code !== 0) reject(new Error(error || 'benchmark child failed')); else { try { resolve(JSON.parse(output)); } catch (cause) { reject(cause); } } });
  });
}
(async () => {
  if (process.argv[2] === '--count') { console.log(JSON.stringify(await run(Number(process.argv[3])))); return; }
  const results = [];
  for (const count of [20, 50, 100]) results.push(await child(count));
  const file = path.resolve(process.argv[2] || 'build-cache/cache-review-reliability-20261113/memory-benchmark.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ protocol: 'visual-set-v2', fixture: '1536x1024 synthetic noise PNG, independent child process per scope', measured: results,
    note: 'RSS includes Node/V8/sharp allocation caches and is observational, not a strict heap limit. Review callbacks are offline stubs, not commercial-quality validation.' }, null, 2));
  console.log(JSON.stringify({ file, results }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
