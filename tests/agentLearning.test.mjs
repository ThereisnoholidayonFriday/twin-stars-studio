import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createAgentLearning, evaluateRules, normalizeRule } from '../desktop/agent-learning.cjs';
import { createLearningRuntime } from '../desktop/learning-runtime.cjs';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { createStudioServices } from '../desktop/studio-services.cjs';
import { SERVICES } from '../desktop/agent-process.cjs';
import { atomic, hash } from '../desktop/service-storage.cjs';
const resources = [];
const project = { id: 'p1', brandProfileId: 'b1', messages: [] };
const other = { id: 'p2', brandProfileId: 'b2', messages: [] };
const rule = (patch = {}) => ({ type: 'reference_required', title: '产品身份参考', instruction: '实际请求必须带产品图', assetIds: [], operation: 'all', ...patch });
async function fixture(options) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-learning-'));
  const store = createAgentLearning(profile, options); resources.push({ profile, store });
  store.configure({ project, enabled: true }); return { profile, store };
}
function approve(store, value = rule(), owner = project, scope = 'project') {
  const [candidate] = store.propose({ project: owner, feedback: '用户纠正：应携带实际产品图，保留原结构。', rules: [value] });
  return store.approve({ project: owner, recordId: candidate.id, scope });
}
afterEach(async () => {
  for (const { store, profile } of resources.splice(0)) {
    store.close();
    const resolved = path.resolve(profile), root = path.resolve(os.tmpdir());
    if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith('studio-learning-')) throw new Error('Unexpected cleanup path');
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
it('keeps candidates inert and freezes each run to its approved rule version', async () => {
  const { store } = await fixture();
  const [candidate] = store.propose({ project, feedback: '必须有产品图', rules: [rule()] });
  const original = store.capture({ project, runId: 'run1' });
  expect(store.context({ binding: original }).rules).toEqual([]);
  store.approve({ project, recordId: candidate.id });
  expect(store.assert({ binding: original, stage: 'dispatch', referenceCount: 0 }).passed).toBe(true);
  const current = store.capture({ project, runId: 'run2' });
  expect(store.capture({ project, runId: 'run2' })).toEqual(current);
  expect(() => store.assert({ binding: current, stage: 'dispatch', referenceCount: 0 })).toThrow('实际携带');
  expect(store.assert({ binding: current, stage: 'dispatch', referenceCount: 1 }).passed).toBe(true);
});
it('isolates project and brand records and requires explicit personal scope', async () => {
  const { store } = await fixture(); approve(store);
  expect(store.list({ project: other }).records).toEqual([]);
  approve(store, rule({ title: '品牌规则' }), project, 'brand');
  expect(store.list({ project: { ...other, brandProfileId: 'b1' } }).records.map(row => row.rule.title)).toEqual(['品牌规则']);
  approve(store, rule({ title: '个人规则' }), project, 'personal');
  expect(store.list({ project: other }).records.map(row => row.rule.title)).toEqual(['个人规则']);
  expect(() => store.approve({ project: other, recordId: store.list({ project }).records[0].id })).toThrow();
});
it('revocation invalidates a captured run even after process restart', async () => {
  const { store } = await fixture(), record = approve(store), binding = store.capture({ project, runId: 'r' });
  store.withdraw({ project, recordId: record.id, reason: '规则不适用' }); store.close();
  expect(() => store.context({ binding })).toThrow('已撤回');
  expect(store.list({ project }).records[0].state).toBe('revoked');
  expect(store.history({ project }).some(row => row.kind === 'revoked')).toBe(true);
});
it('message edits and deletion invalidate source-bound experience across sub-conversations', async () => {
  const { store } = await fixture();
  const owner = { ...project, conversations: [{ messages: [{ id: 'u1', role: 'user', text: '只能改伞布' }] }] };
  const [candidate] = store.propose({ project: owner, feedback: '只能改伞布', messageId: 'u1', rules: [rule()] });
  store.approve({ project: owner, recordId: candidate.id });
  const binding = store.capture({ project: owner, runId: 'r' });
  store.observe({ ...owner, conversations: [] });
  expect(() => store.context({ binding })).toThrow('来源变化');
  expect(() => store.propose({ project: owner, feedback: '假的原文', messageId: 'u1', rules: [rule()] })).toThrow('原消息');
});
it('does not allow candidate data to inject executable predicates or unsupported scopes', async () => {
  const { store } = await fixture();
  expect(() => normalizeRule({ ...rule(), type: 'eval', code: 'process.exit()' })).toThrow();
  const cleaned = normalizeRule({ ...rule(), sql: 'DROP TABLE records', approved: true });
  expect(cleaned.sql).toBeUndefined(); expect(cleaned.approved).toBeUndefined();
  const [candidate] = store.propose({ project, feedback: '反馈', rules: [rule()] });
  expect(() => store.approve({ project, recordId: candidate.id, scope: 'all_accounts' })).toThrow();
  expect(SERVICES.learning).not.toContain('approve'); expect(SERVICES.learning).not.toContain('withdraw');
});
it('requires actual independent observations bound to image, rule version, and applicable assets', async () => {
  const { store } = await fixture(); const record = approve(store, rule({ type: 'visual_check', assetIds: ['A'] }));
  const binding = store.capture({ project, runId: 'r' }), imageHash = 'a'.repeat(64);
  const observation = { ruleId: record.id, status: 'pass', evidence: '实际图中底座轮廓和连接未变' };
  const request = { binding, assetId: 'A', imageHash, observations: [observation] };
  expect(store.review({ ...request, independent: false }).passed).toBe(true);
  expect(() => store.delivery({ binding, assets: [{ assetId: 'A', imageHash }] })).toThrow('独立审核');
  store.review({ ...request, independent: true });
  expect(store.delivery({ binding, assets: [{ assetId: 'A', imageHash }] })).toBe(true);
  expect(() => store.delivery({ binding, assets: [{ assetId: 'A', imageHash: 'b'.repeat(64) }] })).toThrow();
  expect(store.delivery({ binding, assets: [{ assetId: 'B', imageHash }] })).toBe(true);
  expect(store.review({ ...request, independent: true, observations: [observation, observation] }).passed).toBe(false);
});
it('records an explicit unreviewed route without manufacturing passed visual checks', async () => {
  const { store } = await fixture(); approve(store, rule({ type: 'visual_check' })); approve(store, rule({ type: 'approved_size' }));
  const binding = store.capture({ project, runId: 'r' });
  const asset = { assetId: 'A', imageHash: 'a'.repeat(64), approvedSize: { width: 1600, height: 1600 }, actualSize: { width: 1600, height: 1600 } };
  expect(store.delivery({ binding, assets: [asset], unreviewed: true })).toBe(true);
  expect(() => store.delivery({ binding, assets: [asset] })).toThrow();
  expect(() => store.delivery({ binding, assets: [{ ...asset, actualSize: { width: 1254, height: 1254 } }], unreviewed: true })).toThrow('尺寸');
  expect(store.history({ project })[0].kind).toBe('skipped_by_user');
});
it('rechecks the current approved dimensions even when the same pixels already passed review', async () => {
  const { store } = await fixture(); approve(store, rule({ type: 'approved_size' }));
  const binding = store.capture({ project, runId: 'r' });
  const asset = { assetId: 'A', imageHash: 'a'.repeat(64), actualSize: { width: 1600, height: 1600 }, approvedSize: { width: 1600, height: 1600 } };
  store.review({ binding, ...asset, independent: true });
  expect(store.delivery({ binding, assets: [asset] })).toBe(true);
  expect(() => store.delivery({ binding, assets: [{ ...asset, approvedSize: { width: 2000, height: 2000 } }] })).toThrow('当前要求');
});
it('installs source-attributed Max candidates idempotently without approving or migrating a run', async () => {
  const { store } = await fixture();
  expect(store.installPreset({ project }).added).toHaveLength(14);
  expect(store.installPreset({ project }).added).toEqual([]);
  const records = store.list({ project }).records;
  expect(records.every(row => row.state === 'candidate' && /^[a-f0-9]{64}$/.test(row.source.sha256))).toBe(true);
  expect(store.context({ binding: store.capture({ project, runId: 'r' }) }).rules).toEqual([]);
});
it('backs up live WAL state, restores it, and rejects foreign or damaged databases', async () => {
  const { store, profile } = await fixture(); const record = approve(store), binding = store.capture({ project, runId: 'r' });
  const saved = await store.backup(); store.withdraw({ project, recordId: record.id, reason: '测试撤回' });
  const restored = await store.restore(saved.path); expect(restored.previousBackup).toContain('backups');
  expect(store.context({ binding }).rules).toHaveLength(1);
  const wrong = path.join(profile, 'wrong.sqlite'), foreign = new DatabaseSync(wrong); foreign.exec('PRAGMA user_version=1'); foreign.close();
  await expect(store.restore(wrong)).rejects.toThrow();
  expect(store.context({ binding }).rules).toHaveLength(1);
});
it('fails closed on missing and tampered snapshots instead of silently ignoring rules', async () => {
  const { store } = await fixture(); approve(store); const binding = store.capture({ project, runId: 'r' });
  expect(() => store.context({ binding: { ...binding, hash: 'b'.repeat(64) } })).toThrow();
  store.close(); const db = new DatabaseSync(store.filename); db.prepare('UPDATE snapshots SET body=? WHERE id=?').run('{"rules":[]}', binding.id); db.close();
  expect(() => store.context({ binding })).toThrow('校验失败');
});
it.each(['corrupt-database', 'interrupted-restore'])('recovers a %s from backup while preserving the previous files', async kind => {
  const { store } = await fixture(); approve(store); const binding = store.capture({ project, runId: 'r' });
  const saved = await store.backup(); store.close();
  if (kind === 'corrupt-database') await fs.writeFile(store.filename, 'damaged database for recovery test');
  else await atomic(path.join(path.dirname(store.filename), 'restore-pending.json'), { previousBackup: saved.path });
  expect(() => store.context({ binding })).toThrow();
  const result = await store.restore(saved.path);
  expect(result.previousBackup).toContain('unreadable-');
  expect((await fs.stat(path.join(result.previousBackup, 'knowledge.sqlite'))).size).toBeGreaterThan(0);
  expect(store.context({ binding }).rules).toHaveLength(1);
  await expect(fs.stat(path.join(path.dirname(store.filename), 'restore-pending.json'))).rejects.toThrow();
});
it('organizes feedback as candidates only and durably rejects concurrent or repeated paid requests', async () => {
  const { profile, store } = await fixture();
  let captured, calls = 0, release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const arrived = new Promise(resolve => { started = resolve; });
  const services = createStudioServices({ profile, folders: {}, web: {}, credentials: { list: async () => [] }, notify: () => {}, runnerFactory: dependencies => { captured = dependencies; return { shutdown: async () => {} }; } });
  try {
    captured.models.text = async () => { calls++; started(); await gate; return JSON.stringify({ rules: [{ ...rule(), state: 'active', scope: 'personal', code: 'unsafe' }] }); };
    const request = { project: { ...project, participantModelIds: ['model'] }, model: { id: 'model' }, requestId: 'feedback-1', feedback: '保留原始底座' };
    const pending = services.call('learning.organize', request);
    await arrived;
    await expect(services.call('learning.organize', request)).rejects.toThrow('不会重复调用');
    await expect(services.call('learning.restore', {})).rejects.toThrow('等待反馈整理');
    release(); const [candidate] = await pending;
    expect(candidate.state).toBe('candidate'); expect(candidate.scope).toBe('project'); expect(candidate.rule.code).toBeUndefined();
    expect(candidate.feedback).toBe(request.feedback);
    expect(store.context({ binding: store.capture({ project, runId: 'r' }) }).rules).toEqual([]);
    await expect(services.call('learning.organize', request)).rejects.toThrow('不会重复调用');
    const marker = JSON.parse(await fs.readFile(path.join(profile, 'agent-learning/requests/feedback-1.json'), 'utf8'));
    expect(marker.status).toBe('completed'); expect(calls).toBe(1);
    captured.models.text = async () => { calls++; return '{"rules":[{"type":"execute_sql"}]}'; };
    await expect(services.call('learning.organize', { ...request, requestId: 'feedback-2' })).rejects.toThrow('不支持');
    await expect(services.call('learning.organize', { ...request, requestId: 'feedback-2' })).rejects.toThrow('不会重复调用');
    expect(calls).toBe(2); expect(store.list({ project }).records).toHaveLength(1);
  } finally { release(); await services.close(); }
});
it('uses local semantic retrieval with keyword fallback and excludes revoked rules', async () => {
  const { store } = await fixture({ encoder: { modelKey: 'test', encode: async () => { throw new Error('missing local model'); } } });
  const record = approve(store, rule({ title: '伞布颜色', instruction: '保留底座' }));
  expect((await store.search({ project, query: '伞布', semantic: true })).matches[0].record.id).toBe(record.id);
  store.withdraw({ project, recordId: record.id, reason: '停止使用' });
  expect((await store.search({ project, query: '伞布' })).matches).toEqual([]);
});
it('rechecks actual transport payload before any provider call and validates durable evidence', async () => {
  const { store, profile } = await fixture(); approve(store, rule({ type: 'prompt_forbidden', value: '替换底座' }));
  const binding = store.capture({ project, runId: 'r' }), root = path.join(profile, 'skill-runs/r');
  const request = { prompt: '保留底座', images: ['data:image/png;base64,YWJj'], size: '1600x1600' };
  const record = { kind: 'user_request', text: '保留底座' };
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  const contentHash = hash(JSON.stringify(canonical([record])));
  await atomic(path.join(root, 'inputs/evidence/p.json'), { records: [record] });
  const evidenceHash = hash(await fs.readFile(path.join(root, 'inputs/evidence/p.json')));
  await atomic(path.join(root, 'inputs/evidence-index.json'), { contentHash, packets: [{ path: 'inputs/evidence/p.json', sha256: evidenceHash }] });
  await atomic(path.join(root, 'dispatch/a.json'), { callId: 'c', actualPromptSha256: hash(request.prompt), referenceImageHashes: [hash(Buffer.from('abc'))], width: 1600, height: 1600 });
  await atomic(path.join(root, 'studio-job.json'), { id: 'r', projectId: project.id, learning: binding, evidencePackage: { contentHash }, inFlight: { callId: 'c', attemptId: 'a', assetId: 'A', dispatch: { path: 'dispatch/a.json' } } });
  const runtime = createLearningRuntime(profile, store, { root: () => root, snapshot: async () => ({ controls: { plan: { assets: [{ asset_id: 'A', width: 1600, height: 1600 }] } } }) });
  let paid = 0;
  const models = createStudioModels({ list: async () => [] }, async () => { paid++; return { ok: true }; }, undefined, runtime.authorizeDispatch);
  const model = { id: 'm', modelId: 'mock', baseUrl: 'https://example.invalid' }, trace = { runId: 'r', callId: 'c', attemptId: 'a' };
  await expect(models.call(model, 'image', { ...request, prompt: '替换底座' }, undefined, undefined, trace)).rejects.toThrow('不一致');
  expect(paid).toBe(0);
  await models.call(model, 'image', request, undefined, undefined, trace); expect(paid).toBe(1);
  await fs.writeFile(path.join(root, 'inputs/evidence/p.json'), '{"records":[]}');
  await expect(models.call(model, 'image', request, undefined, undefined, trace)).rejects.toThrow('证据版本');
  expect(paid).toBe(1);
});
it('does not confuse model observations with original source evidence or exempt unsupported assertions', () => {
  const rules = [{ id: 'r', rule: rule({ type: 'evidence_required', value: '防水等级IPX4' }) }];
  expect(evaluateRules(rules, { stage: 'dispatch', evidence: [{ kind: 'visual_observation', text: '防水等级IPX4' }] })[0].status).toBe('block');
  expect(evaluateRules(rules, { stage: 'dispatch', evidence: [{ kind: 'user_request', text: '防水等级IPX4' }] })[0].status).toBe('pass');
});
