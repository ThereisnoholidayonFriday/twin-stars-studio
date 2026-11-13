import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createAgentRpc } from '../desktop/agent-rpc.cjs';
import { atomic, hash } from '../desktop/service-storage.cjs';
import { scanPendingFiles } from '../desktop/pending-write-index.cjs';
import { pendingLedgerForRun } from '../desktop/ledger-pending-scope.cjs';
import { askStructuredResponse } from '../desktop/structured-response.cjs';
import { validateSetReview } from '../desktop/review-set-result.cjs';
import { inspectReviewImageBatches } from '../desktop/review-image-batches.cjs';
import { reviewSession } from '../desktop/review-session.cjs';

const roots = [];
async function root() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-recovery-wire-')); roots.push(dir); return dir; }
afterEach(async () => { for (const dir of roots.splice(0)) { if (path.dirname(dir) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('studio-recovery-wire-')) throw new Error('Unsafe test cleanup'); await fs.rm(dir, { recursive: true, force: true }); } });

it('preserves shared-source recovery ownership through RPC calls and callbacks without leaking configuration', async () => {
  const metadata = { code: 'TEXT_RESULT_UNKNOWN', category: 'unknown_submit', requestId: 'request-A', ownerRunId: 'A', ownerProjectId: 'project-A', consumerRunId: 'B', consumerProjectId: 'project-B', sourceTextKey: hash('source'), recoveryOwnerOnly: true };
  const fail = () => { throw Object.assign(new Error('unknown source'), metadata, { apiKey: 'private', config: { secret: 'private' } }); };
  let client, server;
  client = createAgentRpc(message => queueMicrotask(() => server.receive(structuredClone(message))));
  server = createAgentRpc(message => queueMicrotask(() => client.receive(structuredClone(message))), { source: fail, callback: callback => callback() });
  try {
    for (const [method, args] of [['source', []], ['callback', [fail]]]) {
      const error = await client.call(method, args).catch(value => value);
      expect(error).toBeInstanceOf(Error); expect(error).toMatchObject(metadata);
      expect(error.apiKey).toBeUndefined(); expect(error.config).toBeUndefined();
    }
  } finally { client.close(); server.close(); }
});

async function journal(profile, callId, { committed, proposed, brokenJournal = false, malformedTemp = false } = {}) {
  const file = path.join(profile, 'call-ledger', callId + '.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  if (committed) await fs.writeFile(file, JSON.stringify({ callId, ...committed }));
  if (brokenJournal) await fs.writeFile(file + '.pending-write.json', '{broken');
  else {
    const temp = path.basename(file) + '.held.tmp', bytes = malformedTemp ? '{broken' : JSON.stringify({ callId, ...proposed });
    await fs.writeFile(path.join(path.dirname(file), temp), bytes);
    await fs.writeFile(file + '.pending-write.json', JSON.stringify({ version: 1, temp, contentHash: hash(bytes), baseHash: committed ? hash(JSON.stringify({ callId, ...committed })) : null }));
  }
  return file;
}
const scoped = async (profile, job) => pendingLedgerForRun(profile, job, await scanPendingFiles(path.join(profile, 'call-ledger')));

it('ignores another run malformed temp/journal and includes its own committed ledger even if temp is unreadable', async () => {
  const profile = await root();
  await journal(profile, 'foreign-known', { committed: { runId: 'B' }, malformedTemp: true });
  await journal(profile, 'foreign-unknown', { brokenJournal: true });
  const own = await journal(profile, 'own', { committed: { runId: 'A' }, malformedTemp: true });
  expect((await scoped(profile, { id: 'A' })).map(row => row.file)).toEqual([own]);
});

it('blocks damaged current request journals identified by durable budget or dispatch instead of silently skipping them', async () => {
  const profile = await root(), own = await journal(profile, 'budget-call', { brokenJournal: true });
  const generated = await journal(profile, 'image-call', { malformedTemp: true });
  await journal(profile, 'unrelated', { brokenJournal: true });
  await atomic(path.join(profile, 'skill-runs', 'A', 'analysis-budget.json'), { requests: { 'budget-call': { reservedTokens: 1 } } });
  await atomic(path.join(profile, 'skill-runs', 'A', 'dispatch', 'attempt.json'), { callId: 'image-call' });
  const result = await scoped(profile, { id: 'A' });
  expect(result.map(row => row.file).sort()).toEqual([own, generated].sort());
  expect(result.find(row => row.file === own)).toMatchObject({ invalid: true });
});

it('recognizes an initial current ledger write but never attributes an owner request to its consumer', async () => {
  const profile = await root(), own = await journal(profile, 'initial', { proposed: { runId: 'B' } });
  await journal(profile, 'owner-request', { brokenJournal: true });
  const result = await scoped(profile, { id: 'B', failure: { requestId: 'owner-request', ownerRunId: 'A' } });
  expect(result.map(row => row.file)).toEqual([own]);
});

it('does not follow forged pending temp paths outside the ledger', async () => {
  const profile = await root(), file = path.join(profile, 'call-ledger', 'unowned.json');
  await atomic(path.join(profile, 'outside.json'), { callId: 'unowned', runId: 'A' });
  expect(await pendingLedgerForRun(profile, { id: 'A' }, [{ file, temp: '../outside.json' }])).toEqual([]);
});

const assets = [{ asset_id: 'A', direction_id: 'D1', attempt_id: 'attempt-A' }];
function review() { return { observations: ['Actual synthetic pixels'], gates: Object.fromEntries(['within_direction_consistency', 'within_direction_diversity', 'cross_direction_diversity', 'actual_use_readability', 'sequence', 'scope'].map(name => [name, { status: 'pass', evidence: ['Actual synthetic pixels'] }])) }; }

it('bounds structured repairs, rejects repeated malformed replies and never format-retries an unknown transport', async () => {
  const attempts = [];
  await expect(askStructuredResponse({ request: async (correction, attempt) => { attempts.push(attempt); if (attempt) expect(correction).toContain('不是有效 JSON'); return '{broken-' + attempt; } })).rejects.toMatchObject({ category: 'validation' });
  expect(attempts).toEqual([0, 1, 2]);
  let repeats = 0;
  await expect(askStructuredResponse({ request: async () => { repeats++; return '{same'; } })).rejects.toThrow('格式仍不完整');
  expect(repeats).toBe(2);
  let unknown = 0;
  await expect(askStructuredResponse({ request: async () => { unknown++; throw Object.assign(new Error('unknown'), { code: 'TEXT_RESULT_UNKNOWN' }); } })).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' });
  expect(unknown).toBe(1);
});

it('validates observed set gates and repairs malformed structure before recording a successful response', async () => {
  let attempts = 0;
  const result = await askStructuredResponse({ request: async (_correction, attempt) => { attempts++; return JSON.stringify(attempt ? review() : { observations: [], gates: {} }); }, validate: value => validateSetReview(value, assets) });
  expect(attempts).toBe(2); expect(result).toEqual(review());
  const missingRepairs = review(); missingRepairs.gates.scope.status = 'fail';
  expect(() => validateSetReview(missingRepairs, assets)).toThrow('具体修复');
  const invalidSkip = review(); invalidSkip.gates.actual_use_readability.status = 'not_applicable';
  expect(() => validateSetReview(invalidSkip, assets)).toThrow('不能跳过');
});

it('recovers a cached malformed raw overview, reuses batches and never repeats the valid review after a failed commit', async () => {
  const dir = await root(), png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#777' } }).png().toBuffer();
  await fs.writeFile(path.join(dir, 'actual.png'), png);
  const imageAssets = assets.map(asset => ({ ...asset, image: { path: 'actual.png', sha256: hash(png) } }));
  let batches = 0, overview = 0, legacy = true, failCommit = true;
  const options = { root: dir, identity: ['scope', 'current-image'], assetIds: [], inspectAsset: async () => ({}), recordAsset: async () => {},
    inspectSet: async (_session, observe) => {
      const inspected = await inspectReviewImageBatches({ root: dir, assets: imageAssets, observe, overviewProtocol: legacy ? '' : 'validated-json-v1',
        inspectBatch: async () => { batches++; return 'Actual observed pixels'; },
        inspectOverview: async () => {
          if (legacy) { overview++; return '{truncated'; }
          return askStructuredResponse({ request: async (_correction, attempt) => { overview++; return attempt ? JSON.stringify(review()) : '{truncated'; }, validate: value => validateSetReview(value, imageAssets) });
        },
      });
      return legacy ? JSON.parse(inspected.result) : inspected.result;
    },
    recordFinal: async () => { if (failCommit) { failCommit = false; throw new Error('offline commit failed'); } },
  };
  await expect(reviewSession(options)).rejects.toThrow(); legacy = false;
  await expect(reviewSession(options)).rejects.toThrow('offline commit failed');
  expect(batches).toBe(1); expect(overview).toBe(3);
  expect(await reviewSession(options)).toEqual(review());
  expect(batches).toBe(1); expect(overview).toBe(3);
});
