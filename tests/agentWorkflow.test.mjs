import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assetProgress, assertGenerationBudget } from '../desktop/asset-progress.cjs';
import { reviewSession } from '../desktop/review-session.cjs';
import { createDeliveryPackage } from '../desktop/delivery-package.cjs';
import { buildLovartArguments } from '../desktop/lovart-adapter.cjs';
import { hash } from '../desktop/service-storage.cjs';

const dirs = [];
async function temporary() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-workflow-')); dirs.push(dir); return dir; }
afterEach(async () => { for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
function snapshot() {
  return {
    controls: { policy: { commercial_workflow: { version: 1, grade: 'B' } }, plan: { assets: ['a', 'b'].map(asset_id => ({ asset_id, logical_asset_id: asset_id, direction_id: 'D1', width: 128, height: 128, format: 'png' })) } },
    state: { state: 'production_active', approvals: { production: { valid: true, asset_ids: ['a', 'b'], max_total_attempts: 4, scope_hash: 'scope' } }, attempts: [], selected_candidates: {}, reviews: {} },
  };
}
it('counts aliases, failures, interrupted and pending reservations against logical budgets', () => {
  const value = snapshot();
  value.state.attempts = [ { asset_id: 'old-alias', logical_asset_id: 'a', attempt_id: '1', status: 'not_started' }, { asset_id: 'a', logical_asset_id: 'a', attempt_id: '2', status: 'failed' } ];
  expect(assetProgress(value)[0]).toMatchObject({ status: 'budget_exhausted', used: 2, remaining: 0 });
  expect(() => assertGenerationBudget(value, 'a')).toThrow('授权生成额度已用完');
  value.state.attempts[1].status = 'reserved';
  expect(assetProgress(value)[0].status).toBe('in_flight');
});
it('uses explicit extensions without resetting history and also caps by the approved total', () => {
  const value = snapshot(); value.state.attempts = Array.from({ length: 3 }, (_, i) => ({ logical_asset_id: 'a', attempt_id: String(i) }));
  value.state.budget_extensions = { a: { ceiling: 5 } };
  expect(assetProgress(value)[0]).toMatchObject({ used: 3, ceiling: 5, remaining: 1 });
  value.state.approvals.production.max_total_attempts = 3;
  expect(() => assertGenerationBudget(value, 'b')).toThrow('授权生成额度已用完');
});
it('never promotes a self-check, stale report or different image to independent approval', () => {
  const value = snapshot();
  value.state.attempts = [{ logical_asset_id: 'a', attempt_id: '1', producer_id: 'creator', image: { sha256: 'current' } }]; value.state.selected_candidates.a = '1';
  value.state.reviews.a = { passed: true, attempt_id: '1', image: { sha256: 'current' }, reviewer_id: 'creator' };
  expect(assetProgress(value)[0]).toMatchObject({ reviewed: false, status: 'sample_passed' });
  value.state.reviews.a.reviewer_id = 'independent'; expect(assetProgress(value)[0].reviewed).toBe(true);
  value.state.reviews.a.stale = true; expect(assetProgress(value)[0].reviewed).toBe(false);
  value.state.reviews.a.stale = false; value.state.reviews.a.image.sha256 = 'previous';
  expect(assetProgress(value)[0].status).toBe('awaiting_review');
});
it('requires an explicit pilot for an unobserved formal specification and binds the exact budget view', () => {
  const value = snapshot(); value.controls.plan.assets[0].output_contract_id = 'square';
  const initial = assetProgress(value)[0]; expect(initial.status).toBe('needs_probe'); expect(initial.probeVersion).toBeTruthy();
  value.state.attempts.push({ logical_asset_id: 'a', attempt_id: 'earlier', status: 'not_started' });
  expect(assetProgress(value)[0].probeVersion).not.toBe(initial.probeVersion);
  value.state.budget_extensions = { a: { ceiling: 3, pilot_asset_id: 'a' } };
  expect(assetProgress(value)[0]).toMatchObject({ needsProbe: false, ceiling: 3, used: 1 });
  value.state.budget_extensions = {};
  expect(assetProgress(value, { observedSizes: { square: [128, 128] } })[0].needsProbe).toBe(false);
});
it('resumes a reviewer outage with saved actual reports and the same independent session', async () => {
  const root = await temporary(); let outage = true, inspections = 0, setCalls = 0;
  const committed = [], sessions = [];
  const options = { root, identity: ['scope', 'image', 'reviewer'], assetIds: ['a', 'b'],
    inspectAsset: async (aid, session) => { inspections++; sessions.push(session); return { asset_id: aid, reviewer_run_id: session }; },
    recordAsset: async report => committed.push(report.asset_id),
    inspectSet: async (session, observe) => { await observe('chunk', async () => { setCalls++; return 'actual observations'; }); if (outage) { outage = false; throw new Error('network'); } return { reviewer_run_id: session }; },
    recordFinal: async payload => { expect(payload.assets).toHaveLength(2); expect(payload.assets.every(a => a.reviewer_run_id === payload.set_review.reviewer_run_id)).toBe(true); },
  };
  await expect(reviewSession(options)).rejects.toThrow('network'); expect(committed).toEqual(['a', 'b']);
  await reviewSession({ ...options, assetIds: [] });
  expect(inspections).toBe(2); expect(setCalls).toBe(1); expect(new Set(sessions).size).toBe(1);
});
it('keeps a response across a failed control commit and invalidates cache for changed pixels/epochs', async () => {
  const root = await temporary(); let inspections = 0, fail = true;
  const options = { root, identity: ['scope', 'pixel-v1', 0], assetIds: ['a'],
    inspectAsset: async () => { inspections++; return { asset_id: 'a' }; },
    recordAsset: async () => { if (fail) { fail = false; throw new Error('commit'); } },
    inspectSet: async () => ({}), recordFinal: async () => {},
  };
  await expect(reviewSession(options)).rejects.toThrow('commit');
  await reviewSession(options); expect(inspections).toBe(1);
  await reviewSession({ ...options, identity: ['scope', 'pixel-v2', 1] }); expect(inspections).toBe(2);
});

async function deliveryFixture(status = 'partial') {
  const root = await temporary(), value = snapshot();
  const write = async (relative, content) => { const file = path.join(root, relative); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); return { path: relative, sha256: hash(content) }; };
  const image = await write('outputs/r1/a.png', 'synthetic pixels');
  const overview = await write('outputs/r1/overview.html', '<a href="a.png">a</a>');
  value.state.attempts = [{ attempt_id: 'att', asset_id: 'a', producer_id: 'creator', image }]; value.state.selected_candidates.a = 'att';
  value.state.reviews.a = { passed: true, attempt_id: 'att', image, reviewer_id: 'reviewer' };
  if (status === 'complete') value.state.state = 'complete';
  const data = { project_id: 'project', status, approval: value.state.approvals.production, assets: [{ asset_id: 'a', ...image }], support_files: [overview], unfinished_assets: status === 'partial' ? [{ asset_id: 'b', reason: 'missing' }] : [], set_qa_status: status === 'delivered_unreviewed' ? 'skipped_by_user' : 'not_certified_by_partial_export' };
  const binding = await write('outputs/r1/delivery_manifest.json', JSON.stringify(data));
  value.state[status === 'complete' ? 'delivery' : status === 'partial' ? 'partial_delivery' : 'unreviewed_delivery'] = binding;
  const packages = createDeliveryPackage({ root: () => root, snapshot: async () => value });
  return { root, value, data, packages, binding, write };
}
it('copies only verified delivery files to a fresh portable folder and labels unfinished scope', async () => {
  const { root, packages, binding } = await deliveryFixture();
  await fs.writeFile(path.join(root, 'private-job.txt'), 'not exported');
  const first = await packages.exportTo('run', root, binding.sha256), second = await packages.exportTo('run', root, binding.sha256);
  expect(first.directory).not.toBe(second.directory);
  expect((await fs.readdir(first.directory)).sort()).toEqual(['a.png', 'delivery-manifest.json', 'overview.html']);
  const manifest = JSON.parse(await fs.readFile(path.join(first.directory, 'delivery-manifest.json'), 'utf8'));
  expect(manifest.status).toBe('partial'); expect(manifest.unfinished_assets).toEqual([{ asset_id: 'b', reason: 'missing' }]);
  expect(manifest.assets[0].path).toBe('a.png');
});
it('rejects changed manifest versions and damaged output bytes before export', async () => {
  const { root, packages } = await deliveryFixture();
  await expect(packages.inspect('run', 'old-version')).rejects.toThrow('版本已更新');
  await fs.writeFile(path.join(root, 'outputs/r1/a.png'), 'tampered');
  await expect(packages.exportTo('run', root)).rejects.toThrow('已改变或损坏');
});
it('rechecks rule authorization after copying and never finalizes a revoked delivery', async () => {
  const { root, value } = await deliveryFixture(); let checks = 0;
  const packages = createDeliveryPackage({ root: () => root, snapshot: async () => value }, async () => {
    if (++checks === 2) throw new Error('规则已撤回');
  });
  await expect(packages.exportTo('run', root)).rejects.toThrow('规则已撤回');
  expect(checks).toBe(2);
  const folders = await fs.readdir(root);
  expect(folders.some(name => name.startsWith('Twin-Stars-'))).toBe(false);
  const incomplete = folders.find(name => name.startsWith('.twin-stars-incomplete-'));
  expect(incomplete).toBeTruthy();
  expect(await fs.readdir(path.join(root, incomplete))).not.toContain('delivery-manifest.json');
});
it.each(['image', 'review', 'scope'])('marks a historical delivery stale after a current %s change', async change => {
  const { packages, value } = await deliveryFixture();
  if (change === 'image') value.state.selected_candidates.a = 'new';
  if (change === 'review') value.state.reviews.a.stale = true;
  if (change === 'scope') value.state.approvals.production = { ...value.state.approvals.production, scope_hash: 'new' };
  expect((await packages.summary('run')).stale).toBe(true);
  await expect(packages.inspect('run')).rejects.toThrow();
});
it('exports explicitly unreviewed work without calling it approved', async () => {
  const { packages, value, root } = await deliveryFixture('delivered_unreviewed'); value.state.reviews = {};
  expect((await packages.summary('run')).status).toBe('delivered_unreviewed');
  const result = await packages.exportTo('run', root);
  expect(JSON.parse(await fs.readFile(path.join(result.directory, 'delivery-manifest.json'), 'utf8')).set_qa_status).toBe('skipped_by_user');
});
it('selects a new partial delivery after revising a previously completed project', async () => {
  const { packages, value, data, binding, write } = await deliveryFixture();
  const oldComplete = { ...data, status: 'complete' };
  value.state.delivery = await write('outputs/delivery_manifest.json', JSON.stringify(oldComplete));
  value.state.partial_delivery = await write('outputs/partial-r2/delivery_manifest.json', JSON.stringify(data));
  expect((await packages.summary('run')).status).toBe('partial');
  expect((await packages.summary('run')).version).toBe(value.state.partial_delivery.sha256);
  expect((await packages.inspect('run')).binding.path).not.toBe(binding.path);
});
it('rejects manifest paths outside the run even when the bytes match', async () => {
  const { packages, value, data, write } = await deliveryFixture();
  const outside = await temporary(); await fs.writeFile(path.join(outside, 'secret'), 'secret');
  data.support_files = [{ path: path.join(outside, 'secret'), sha256: hash('secret') }];
  value.state.partial_delivery = await write('outputs/r1/delivery_manifest.json', JSON.stringify(data));
  await expect(packages.inspect('run')).rejects.toThrow('路径超出授权范围');
});
it('sends the actual repair prompt and both references to an array-capable Lovart tool', () => {
  const config = { fields: { prompt: 'prompt', image: 'refs', model: 'model', resolution: 'resolution' } };
  const tool = { inputSchema: { properties: { prompt: { type: 'string' }, refs: { type: 'array' }, model: { type: 'string' }, resolution: { type: 'string' } } } };
  const input = { prompt: 'repair this actual canvas', images: ['canvas', 'product'] };
  expect(buildLovartArguments(config, tool, input)).toMatchObject({ prompt: input.prompt, refs: input.images, model: 'vertex/nano-banana-2-1', resolution: '2K' });
  tool.inputSchema.properties.refs.type = 'string';
  expect(() => buildLovartArguments(config, tool, input)).toThrow('只支持一张参考图');
});
