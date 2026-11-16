const { evidenceRecords, verifySourceQuotes } = require('./evidence-package.cjs');

const VERSION = 'current-user-source-1';
const ALIASES = new Set(['user_request', 'user:task']);
const failure = (source, message, recordId) => Object.assign(new Error(message), {
  category: 'validation', code: 'COPY_SOURCE_MISMATCH',
  details: { ...(recordId ? { id: recordId } : {}), sourceId: source?.source_id || source?.locator, sourceReference: source?.path, quote: source?.quote,
    instruction: '使用当前用户来源的准确 SRC ID 和路径；引文须逐字来自当前用户原句。不得将文件内容或模型说明作为用户授权。' },
});

// Only evidence constructed from this run's current user prompt is eligible.
// A document named user_request, an old prompt or a model-declared origin is not.
function userSourceContext(packets, prompt, answers = []) {
  const expected = evidenceRecords([], [], [], prompt);
  const records = packets.flatMap(packet => packet.records.filter(row => row.kind === 'user_request'));
  if (records.length !== expected.length || records.some(row => !expected.some(item => JSON.stringify(item) === JSON.stringify(row)))) {
    throw failure({}, '用户来源与当前任务不一致，请重新建立当前资料证据包');
  }
  const questionStart = prompt.indexOf('\n用户补充资料缺口：\n');
  const userRanges = [{ start: 0, end: questionStart < 0 ? prompt.length : questionStart }];
  if (questionStart >= 0) for (const answer of answers) {
    if (answer?.source?.type !== 'user_message' || typeof answer.answer !== 'string' || !answer.answer.trim()) continue;
    const needle = '用户回答：' + answer.answer;
    for (let offset = prompt.indexOf(needle, questionStart); offset >= 0; offset = prompt.indexOf(needle, offset + needle.length)) userRanges.push({ start: offset + '用户回答：'.length, end: offset + needle.length });
  }
  const entries = packets.flatMap(packet => packet.records.filter(row => row.kind === 'user_request').map(row => ({
    source_id: row.id, path: `inputs/evidence/${packet.id}.json`, start: row.start, end: row.end, text: row.text,
    allowedRanges: userRanges.filter(range => range.start < row.end && range.end > row.start).map(range => ({ start: Math.max(range.start, row.start) - row.start, end: Math.min(range.end, row.end) - row.start })),
  })));
  return { records, entries, allRecords: packets.flatMap(packet => packet.records), instruction: `当前用户要求的跨包来源索引（与文件正文分开，不是新增批准）：${JSON.stringify(entries)}\n引用用户原句时使用此索引的 source.path、source.locator；不得填写 user_request 或 user:task 别名。origin 为 user_request 或 user_message 的条目只能引用此用户索引，不能改绑文件来源来规避校验；混合要求须区分各自来源。只引用当前实际用户原句，不把模型的解释作为授权。用户来源可能在后续包，当前包可引用；本包覆盖仍须逐条完成，不能以用户来源代替文件覆盖。` };
}

function normalizeUserSourceReferences(bundle, context, prior = {}) {
  const result = structuredClone(bundle), repairs = [], verified = new Map(), questionContexts = new Map();
  const reference = (source, recordId, allowQuestionContext = false) => {
    if (!source || typeof source !== 'object') return source;
    if (!allowQuestionContext && source.source_scope === 'unresolved_context') throw failure(source, '未决问题上下文不能充当用户事实或授权', recordId);
    const ids = [source.source_id, source.locator].filter(value => value !== undefined && value !== '');
    const alias = ids.some(value => ALIASES.has(value)) || ALIASES.has(source.path);
    const current = ids.some(value => context.entries.some(entry => entry.source_id === value));
    if (!alias && !current) return source;
    if (typeof source.quote !== 'string' || !source.quote.trim()) throw failure(source, '用户来源别名缺少逐字引文');
    const candidates = context.entries.filter(entry => {
      if (ids.some(value => !ALIASES.has(value) && value !== entry.source_id)) return false;
      if (source.path && !ALIASES.has(source.path) && source.path !== entry.path) return false;
      try {
        verifySourceQuotes({ requirements: { requirements: [{ requirement_id: recordId, source: { locator: entry.source_id, quote: source.quote } }] } }, context.records);
        // A literal occurrence in a generated question is not a user answer.
        return allowQuestionContext || entry.allowedRanges.some(range => entry.text.slice(range.start, range.end).includes(source.quote));
      } catch { return false; }
    });
    if (candidates.length !== 1) throw failure(source, '用户来源别名无法唯一对应当前用户原句；保留原结果等待修正');
    const entry = candidates[0];
    const contextOnly = !entry.allowedRanges.some(range => entry.text.slice(range.start, range.end).includes(source.quote));
    if (!contextOnly) verified.set(recordId, entry.source_id);
    else questionContexts.set(recordId, entry.source_id);
    if (!alias && (!contextOnly || source.source_scope === 'unresolved_context')) return source;
    repairs.push({ recordId, from: structuredClone(source), source_id: entry.source_id, path: entry.path, ...(contextOnly ? { rule: 'recorded-question-context-only' } : {}) });
    return { ...source, path: entry.path, locator: entry.source_id, ...(source.source_id !== undefined ? { source_id: entry.source_id } : {}), ...(contextOnly ? { source_scope: 'unresolved_context' } : {}) };
  };
  for (const [role, key, idKey] of [['requirements', 'requirements', 'requirement_id'], ['copy_master', 'entries', 'copy_id']]) {
    for (const row of result[role]?.[key] || []) {
      if (row.origin === 'agent_proposal') continue;
      row.source = reference(row.source, row[idKey]);
      if (['user_request', 'user_message'].includes(row.origin) && !context.entries.some(entry => entry.source_id === (row.source?.source_id || row.source?.locator))) {
        throw failure(row.source, '用户要求不能引用文件或未知来源；请使用用户索引中的实际原句和 SRC ID：' + row[idKey], row[idKey]);
      }
    }
  }
  const productRows = [
    ...(result.product_master?.facts || []).map(row => ({ row, id: row.fact_id })),
    ...require('./source-coverage.cjs').PRODUCT_COLLECTIONS.flatMap(([key, idKey, kind]) => (result.product_master?.[key] || []).filter(row => row && typeof row === 'object').map(row => ({ row, id: row[idKey], contextOnly: kind === 'gap' }))),
  ];
  for (const { row, id, contextOnly } of productRows) {
    if (row.origin === 'agent_proposal') continue;
    if (row.source) row.source = reference(row.source, id, contextOnly);
    for (const key of ['sources', 'evidence', 'evidence_ids']) if (Array.isArray(row[key])) row[key] = row[key].map(source => reference(source, id, contextOnly));
  }
  // Named evidence nodes can themselves carry a user alias. Resolve their
  // source objects, retaining node IDs and every non-reference field.
  for (const key of ['evidence_sources', 'evidence_views']) for (const row of result.product_master?.[key] || []) {
    const id = row.evidence_id || row.view_id || row.source_id || row.locator;
    // A catalog definition identifies a saved source; it makes no assertion.
    // Canonical identity is sufficient here. Consumers still need exact quotes.
    const definition = source => {
      if (!source || typeof source !== 'object' || typeof source.quote === 'string' && source.quote.trim()) return reference(source, id);
      const ids = [source.source_id, source.locator].filter(Boolean);
      const known = context.entries.filter(entry => ids.includes(entry.source_id));
      if (known.length === 1 && ids.every(key => key === known[0].source_id || ALIASES.has(key)) && (!source.path || source.path === known[0].path || ALIASES.has(source.path))) {
        const entry = known[0];
        if (ids.some(key => ALIASES.has(key)) || ALIASES.has(source.path)) {
          repairs.push({ recordId: id, rule: 'catalog-identity-only', from: structuredClone(source), source_id: entry.source_id, path: entry.path });
          return { ...source, path: entry.path, locator: entry.source_id, ...(source.source_id !== undefined ? { source_id: entry.source_id } : {}) };
        }
        return source;
      }
      return reference(source, id);
    };
    if (row.source) row.source = definition(row.source);
    else {
      const normalized = definition(row);
      Object.assign(row, normalized);
    }
    for (const field of ['sources', 'evidence', 'evidence_ids']) if (Array.isArray(row[field])) row[field] = row[field].map(definition);
  }
  // Coverage aliases have no quote of their own. Resolve only via the actual
  // cited records, never by a model's reason text or a guess at a source ID.
  if (Array.isArray(result._coverage)) for (const row of result._coverage) {
    if (!ALIASES.has(row.source_id)) continue;
    const ids = Array.isArray(row.record_ids) ? row.record_ids : [];
    const combined = require('./control-pages.cjs').mergePages(prior, Object.fromEntries(Object.entries(result).filter(([key]) => !key.startsWith('_'))));
    const checks = verifySourceQuotes(combined, context.allRecords || context.records, { allowUnresolved: true, userRanges: new Map(context.entries.map(entry => [entry.source_id, entry.allowedRanges])) });
    const targets = new Set(ids.flatMap(id => {
      const citations = checks.filter(check => check.id === id && !check.deferred).flatMap(check => check.source_ids);
      const gap = require('./source-coverage.cjs').targetIndex(combined).get(id)?.kind === 'gap';
      return citations.length ? citations : [verified.get(id) || (gap ? questionContexts.get(id) : undefined)];
    }));
    if (!ids.length || targets.size !== 1 || !context.records.some(record => targets.has(record.id))) throw failure({ source_id: row.source_id }, '用户来源覆盖别名缺少唯一且已核实的条目引用');
    row.source_id = [...targets][0];
  }
  return { result, repairs };
}

function packetCoverageRecords(packetRecords, context, coverage) {
  const cited = new Set((coverage || []).map(row => row.source_id));
  // Cross-packet user references are permitted, other unprocessed files are not.
  return [...new Map([...packetRecords, ...context.records.filter(row => cited.has(row.id))].map(row => [row.id, row])).values()];
}

module.exports = { VERSION, userSourceContext, normalizeUserSourceReferences, packetCoverageRecords };
