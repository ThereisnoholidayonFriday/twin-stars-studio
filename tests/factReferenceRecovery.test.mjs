import { expect, it } from 'vitest';
import { hash } from '../desktop/service-storage.cjs';
import { evidenceRecords, evidencePackets, verifySourceQuotes } from '../desktop/evidence-package.cjs';
import { userSourceContext, normalizeUserSourceReferences } from '../desktop/user-source-context.cjs';
import { recoverSavedSourcePage, recoverSourcePage, graphOptions } from '../desktop/source-reference-recovery.cjs';
import { mergePages } from '../desktop/control-pages.cjs';

function fixture() {
  const prompt = '制作套图。\n用户补充资料缺口：\n请选择近圆或方形？\n用户回答：近圆';
  const records = evidenceRecords([{ source: '规格.txt', text: '原始规格：100 cm。', fileSha256: 'file-hash' }], [], [], prompt);
  const packets = records.map(record => evidencePackets([record])[0]);
  const context = userSourceContext(packets, prompt, [{ answer: '近圆', source: { type: 'user_message' } }]);
  const fact = { fact_id: 'F-user', text: '用户要求近圆伞型', origin: 'user_request', status: 'proposed', evidence: [{ path: 'user_request', locator: 'user_request', quote: '近圆' }] };
  const state = { page: 3, cursor: 'finish', result: { product_master: { facts: [fact], evidence_sources: [], evidence_views: [] } },
    coverage: [{ source_id: 'user_request', record_ids: ['F-user'], reason: '实际用户答复' }], guard: { calls: 15, sourceRepairs: { page: 2 } } };
  const check = (bundle, partial = false) => verifySourceQuotes(bundle, records, graphOptions(packets, partial));
  return { prompt, records, packets, context, fact, state, check };
}

it('repairs a cached fact omitted from the latest page without changing saved bytes, identity, text or counters', async () => {
  const f = fixture(), before = structuredClone(f.state), saved = recoverSavedSourcePage(f.state, f.packets, f.context);
  expect(f.state).toEqual(before);
  const current = { product_master: { facts: [] }, _coverage: [], _page: { complete: true, next: '' } };
  let calls = 0;
  const page = await recoverSourcePage({ response: current, prior: saved.result, packets: f.packets, context: f.context, binding: 'same-page',
    persist: async () => {}, reserve: async () => { calls++; }, request: async () => { throw Error('Must not call'); } });
  const combined = mergePages(saved.result, { product_master: page.authored.product_master });
  expect(f.check(combined)[0]).toMatchObject({ id: 'F-user', source_id: f.context.entries[0].source_id, quoteVerified: true });
  const repaired = combined.product_master.facts[0];
  expect({ ...repaired, evidence: f.fact.evidence }).toEqual(f.fact);
  expect(saved.coverage[0].source_id).toBe(f.context.entries[0].source_id);
  expect(saved.audit).toMatchObject({ modelCalls: 0, semanticValidation: 'not_performed', beforeHash: hash({ ...before.result, _coverage: before.coverage }) });
  expect(saved.repairs).toHaveLength(1); expect(calls).toBe(0);
  expect(recoverSavedSourcePage({ ...f.state, result: saved.result, coverage: saved.coverage }, f.packets, f.context).repairs).toEqual([]);
});

it('canonicalizes both sides of the same ID before merge; altered business text still conflicts', () => {
  const f = fixture(), saved = recoverSavedSourcePage(f.state, f.packets, f.context);
  const current = normalizeUserSourceReferences({ product_master: { facts: [f.fact] } }, f.context).result;
  expect(mergePages(saved.result, current).product_master.facts).toHaveLength(1);
  current.product_master.facts[0].text = '方形';
  expect(() => mergePages(saved.result, current)).toThrow('重复ID内容冲突');
});

it.each(['question-only', 'ambiguous', 'missing-quote', 'wrong-path', 'unknown-SRC', 'changed-number'])('blocks unsafe saved aliases before any call (%s)', kind => {
  const f = fixture(), source = f.fact.evidence[0];
  if (kind === 'question-only') source.quote = '方形';
  if (kind === 'missing-quote') delete source.quote;
  if (kind === 'wrong-path') source.path = 'inputs/evidence/other.json';
  if (kind === 'unknown-SRC') source.locator = 'SRC-no-such-source';
  if (kind === 'changed-number') source.quote = '101 cm';
  if (kind === 'ambiguous') {
    const prompt = '近圆' + '甲'.repeat(2600) + '近圆';
    f.packets = evidencePackets(evidenceRecords([], [], [], prompt)); f.context = userSourceContext(f.packets, prompt);
  }
  expect(() => recoverSavedSourcePage(f.state, f.packets, f.context)).toThrow();
});

it('resolves an indirect alias node and coverage to the user SRC without collapsing the evidence node identity', () => {
  const f = fixture();
  f.fact.evidence = ['EV-user'];
  f.state.result.product_master.evidence_sources = [{ evidence_id: 'EV-user', source: { path: 'user:task', locator: 'user:task', quote: '近圆' } }];
  const saved = recoverSavedSourcePage(f.state, f.packets, f.context);
  expect(saved.result.product_master.facts[0].evidence).toEqual(['EV-user']);
  expect(saved.result.product_master.evidence_sources[0].evidence_id).toBe('EV-user');
  expect(saved.coverage[0].source_id).toBe(f.context.entries[0].source_id);
  expect(f.check(saved.result).every(row => row.source_ids.includes(f.context.entries[0].source_id))).toBe(true);
});

it('defers missing named dependencies across pages or packets, then requires the final graph to close', () => {
  const f = fixture(), bundle = { product_master: { facts: [{ fact_id: 'F1', evidence: ['EV-later'] }], evidence_sources: [] } };
  expect(f.check(bundle, true)).toMatchObject([{ id: 'F1', deferred: true, reference_id: 'EV-later' }]);
  expect(() => f.check(bundle)).toThrow('未知来源');
  bundle.product_master.evidence_sources.push({ evidence_id: 'EV-later', source: { locator: f.records[0].id, path: `inputs/evidence/${f.packets[0].id}.json`, quote: '100 cm' } });
  expect(f.check(bundle).every(row => !row.deferred)).toBe(true);
});

it('supports a named source with a direct locator and a convergent acyclic graph', () => {
  const f = fixture(), bundle = { product_master: { facts: [{ fact_id: 'F', evidence: ['E1', 'E2'] }], evidence_sources: [
    { evidence_id: 'E1', source: { locator: 'E3' } }, { evidence_id: 'E2', source: { locator: 'E3' } },
    { evidence_id: 'E3', locator: f.records[0].id, path: `inputs/evidence/${f.packets[0].id}.json`, quote: '100 cm' },
  ] } };
  expect(f.check(bundle).every(row => row.source_ids[0] === f.records[0].id)).toBe(true);
  bundle.product_master.evidence_sources.pop();
  bundle.product_master.facts[0].evidence = [{ evidence_id: 'E1', quote: '100 cm' }];
  expect(f.check(bundle, true).some(row => row.deferred)).toBe(true);
  expect(() => f.check(bundle)).toThrow('未知来源');
});

it('types a recorded gap as unresolved and rejects attempts to promote it to a fact', async () => {
  const { verifyEvidenceCoverage } = await import('../desktop/evidence-package.cjs');
  const f = fixture(), bundle = { product_master: { facts: [], unknown_regions: [{ unknown_id: 'UNKNOWN', text: '待核实' }] } };
  const rows = f.records.map((record, i) => ({ source_id: record.id, record_ids: i === 0 ? ['UNKNOWN'] : [], reason: '检查过' }));
  const normalized = verifyEvidenceCoverage(f.records, rows, bundle);
  expect(normalized.audit.targets).toEqual([{ record_id: 'UNKNOWN', kind: 'gap', state: 'unresolved', evidence_source_ids: [] }]);
  normalized.coverage[0].record_refs[0].kind = 'fact';
  expect(() => verifyEvidenceCoverage(f.records, normalized.coverage, bundle)).toThrow('覆盖类型或解决状态');
});

it.each(['cycle', 'unknown-SRC', 'duplicate-node', 'raw-collision', 'conflicting-ids', 'path', 'quote', 'parent-quote', 'proposal', 'wrong-domain', 'bare-user-alias'])('rejects invalid fact graph edges immediately (%s)', kind => {
  const f = fixture(), node = { evidence_id: 'E1', source: { locator: f.records[0].id, path: `inputs/evidence/${f.packets[0].id}.json`, quote: '100 cm' } };
  const product = { facts: [{ fact_id: 'F1', evidence: ['E1'] }], evidence_sources: [node] };
  if (kind === 'cycle') node.source = { locator: 'E2' }, product.evidence_sources.push({ evidence_id: 'E2', source: { locator: 'E1' } });
  if (kind === 'unknown-SRC') node.source.locator = 'SRC-unknown';
  if (kind === 'duplicate-node') product.evidence_sources.push(structuredClone(node));
  if (kind === 'raw-collision') node.evidence_id = f.records[0].id;
  if (kind === 'conflicting-ids') node.source.source_id = f.context.entries[0].source_id;
  if (kind === 'path') node.source.path = 'inputs/evidence/wrong.json';
  if (kind === 'quote') node.source.quote = '101 cm';
  if (kind === 'parent-quote') product.facts[0].evidence = [{ evidence_id: 'E1', quote: '101 cm' }];
  if (kind === 'proposal') node.origin = 'agent_proposal';
  if (kind === 'wrong-domain') product.facts[0].origin = 'user_request';
  if (kind === 'bare-user-alias') product.facts[0].evidence = ['user_request'];
  try { f.check({ product_master: product }, true); throw Error('Expected rejection'); }
  catch (error) { expect(error.referenceRecovery).toBe(true); expect(error.code).toMatch(/^FACT_REFERENCE_/); }
});

it('rejects a known bad graph without reserving a field repair or retrying a full page', async () => {
  const f = fixture(); let calls = 0, pending;
  const response = { product_master: { facts: [{ fact_id: 'F', evidence: ['SRC-invented'] }] } };
  const run = () => recoverSourcePage({ response, pending, binding: 'unchanged', packets: f.packets, context: f.context,
    persist: async state => { pending = state; }, reserve: async () => { calls++; }, request: async () => { calls++; } });
  await expect(run()).rejects.toMatchObject({ code: 'FACT_REFERENCE_UNKNOWN', referenceRecovery: true });
  await expect(run()).rejects.toMatchObject({ code: 'FACT_REFERENCE_UNKNOWN' });
  expect(calls).toBe(0);
});
