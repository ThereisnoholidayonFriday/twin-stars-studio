const { hash } = require('./service-storage.cjs');
const VERSION = 'source-coverage-2';
// An ID's type comes from its saved collection, never its spelling or a
// model's coverage explanation. A recorded gap is not a verified fact.
const PRODUCT_COLLECTIONS = [
  ['invariants', 'invariant_id', 'protection'],
  ['unknown_regions', 'unknown_id', 'gap'],
  ['forbidden_changes', 'forbid_id', 'restriction'],
  ['brand_rules', 'rule_id', 'brand_rule'],
];
function targetIndex(bundle) {
  const index = new Map();
  for (const [role, collection, idKey, kind] of [
    ['product_master', 'facts', 'fact_id', 'fact'], ['requirements', 'requirements', 'requirement_id', 'requirement'], ['copy_master', 'entries', 'copy_id', 'copy'],
    ...PRODUCT_COLLECTIONS.map(([collection, idKey, kind]) => ['product_master', collection, idKey, kind]),
  ]) {
    const rows = bundle[role]?.[collection] || [];
    if (!Array.isArray(rows)) throw Object.assign(new Error('覆盖控制集合必须是数组：' + collection), { category: 'validation', code: 'SOURCE_COVERAGE_FORMAT', referenceRecovery: true });
    for (const row of rows) {
      const id = row?.[idKey];
      if (typeof id !== 'string' || !id) continue;
      if (index.has(id)) throw Object.assign(new Error('覆盖条目 ID 存在重复或类型歧义：' + id), { category: 'validation', code: 'SOURCE_COVERAGE_AMBIGUOUS', referenceRecovery: true });
      index.set(id, { row, role, collection, kind });
    }
  }
  return index;
}
function normalizeCoverage(records, coverage, bundle, options = {}) {
  const index = targetIndex(bundle), known = new Set(records.map(row => row.id)), seen = new Set(), auxiliaryChecks = new Map();
  const fail = (code, message, details) => { throw Object.assign(new Error(message), { category: 'validation', code, details, referenceRecovery: true }); };
  const normalized = (coverage || []).map(row => {
    if (!known.has(row.source_id)) fail('SOURCE_COVERAGE_UNKNOWN_SOURCE', '资料覆盖记录引用未知来源：' + row.source_id, { sourceId: row.source_id });
    if (!Array.isArray(row.record_ids) || typeof row.reason !== 'string' || !row.reason.trim()) fail('SOURCE_COVERAGE_FORMAT', '资料覆盖记录缺少处理说明：' + row.source_id, { sourceId: row.source_id });
    const unknown = row.record_ids.filter(id => !index.has(id));
    if (unknown.length) fail('SOURCE_COVERAGE_UNKNOWN_RECORDS', '资料覆盖记录引用不存在的事实/需求/文案或已定义控制条目：' + row.source_id, { sourceId: row.source_id, recordIds: unknown });
    const record_refs = row.record_ids.map(id => {
      const target = index.get(id), value = target.row;
      if (['fact', 'requirement', 'copy'].includes(target.kind)) return { record_id: id, kind: target.kind, state: value.origin === 'agent_proposal' ? 'proposal' : 'recorded' };
      if (typeof value.text !== 'string' || !value.text.trim()) fail('SOURCE_COVERAGE_EMPTY_CONTROL', '覆盖控制条目缺少实际正文：' + id, { recordId: id });
      for (const key of ['sources', 'evidence', 'evidence_ids']) if (value[key] !== undefined && !Array.isArray(value[key])) fail('SOURCE_COVERAGE_FORMAT', '覆盖控制来源列表格式无效：' + id, { recordId: id });
      const references = [value.source, ...(value.sources || []), ...(value.evidence || []), ...(value.evidence_ids || [])].filter(Boolean);
      const unresolved = target.kind === 'gap';
      if (!references.length && !unresolved) fail('SOURCE_COVERAGE_UNBOUND_CONTROL', '保护或规则条目缺少可追溯依据：' + id, { recordId: id });
      if (references.length && value.origin !== 'agent_proposal') {
        if (!auxiliaryChecks.has(id)) {
          // Reuse the SAME strict graph/quote validator. The temporary fact_id
          // is diagnostic only and is never written into product controls.
          const checks = require('./evidence-package.cjs').verifySourceQuotes({ requirements: bundle.requirements,
            product_master: { ...bundle.product_master, facts: [{ ...value, fact_id: id }] } }, options.allRecords || records, { ...options, allowUnresolved: false, unresolvedIds: unresolved ? new Set([id]) : new Set() });
          auxiliaryChecks.set(id, checks.filter(check => check.id === id));
        }
      }
      // source_id names the material being handled, not a claim that every
      // related output was proven by that source. Record actual support
      // separately (e.g. a user's answer overriding an ambiguous file).
      const evidence_source_ids = [...new Set((auxiliaryChecks.get(id) || []).flatMap(check => check.source_ids || []))];
      return { record_id: id, kind: target.kind, state: unresolved ? 'unresolved' : value.origin === 'agent_proposal' ? 'proposal' : 'source_bound', evidence_source_ids };
    });
    if (row.coverage_version !== undefined && row.coverage_version !== VERSION) fail('SOURCE_COVERAGE_VERSION', '未知覆盖协议版本', { version: row.coverage_version });
    if (row.record_refs !== undefined && !require('node:util').isDeepStrictEqual(row.record_refs, record_refs)) fail('SOURCE_COVERAGE_TYPE_CONFLICT', '覆盖类型或解决状态与保存正文不一致', { sourceId: row.source_id });
    seen.add(row.source_id);
    return { ...row, coverage_version: VERSION, record_refs };
  });
  const missing = records.filter(row => !seen.has(row.id));
  if (missing.length) fail('SOURCE_COVERAGE_MISSING', '尚未处理这些来源记录：' + missing.map(row => row.id).join('、'), { sourceIds: missing.map(row => row.id) });
  return { coverage: normalized, audit: { version: VERSION, beforeHash: hash(coverage || []), resultHash: hash(normalized),
    targets: [...new Map(normalized.flatMap(row => row.record_refs).map(row => [row.record_id, row])).values()],
    auxiliaryQuoteChecks: [...auxiliaryChecks.values()].flat(), semanticValidation: 'not_performed', modelCalls: 0 } };
}
module.exports = { VERSION, PRODUCT_COLLECTIONS, targetIndex, normalizeCoverage };
