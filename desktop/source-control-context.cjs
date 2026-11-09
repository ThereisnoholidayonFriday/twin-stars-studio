const { verifySourceQuotes } = require('./evidence-package.cjs');
const ROLES = {
  product_master: ['facts', 'fact_id'],
  requirements: ['requirements', 'requirement_id'],
  copy_master: ['entries', 'copy_id'],
};
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const stable = value => JSON.stringify(canonical(value));
const parentKey = row => row.kind === 'original_text' && row.fileSha256 && Number.isInteger(row.sourceStart)
  ? stable([row.kind, row.folderId || null, row.version || null, row.fileSha256, row.relativePath || row.fileId || null])
  : stable([row.kind, row.folderId || null, row.sourceId || null, row.relativePath || null, row.locator || row.source || null, row.version || null, row.fileSha256 || null, row.parentSourceStart ?? null]);

function citations(row) {
  return [row.source, ...(Array.isArray(row.evidence) ? row.evidence : []), ...(row.source_id ? [{ source_id: row.source_id }] : [])].filter(Boolean);
}
function sourceId(source) {
  if (typeof source === 'string') return /^SRC-/.test(source) ? source : undefined;
  return source?.source_id || (/^SRC-/.test(source?.locator || '') ? source.locator : undefined);
}
function sameParent(previous, current) {
  if (previous.kind && previous.kind !== current.kind) return false;
  if ((previous.folderId || current.folderId) && previous.folderId !== current.folderId) return false;
  if (previous.folderId && previous.relativePath && current.relativePath)
    return previous.relativePath === current.relativePath;
  if (previous.sourceId && current.sourceId) return previous.sourceId === current.sourceId;
  if (previous.fileSha256 && current.fileSha256 && previous.fileSha256 !== current.fileSha256) return false;
  const previousLocation = previous.locator || previous.source || previous.relativePath;
  return !!previousLocation && previousLocation === (current.locator || current.source || current.relativePath);
}
function quoteSources(start, quote, records) {
  if (typeof quote !== 'string' || !quote.trim()) return [];
  try {
    const [check] = verifySourceQuotes({ requirements: { requirements: [{ requirement_id: 'context-only', source: { locator: start.id, quote } }] } }, records);
    return records.filter(row => check.source_ids.includes(row.id));
  } catch { return []; }
}
function resolveCitation(citation, records, previousRecords) {
  const id = sourceId(citation), quote = plain(citation) ? citation.quote : undefined;
  const exact = records.find(row => row.id === id);
  if (exact) return quote === undefined ? [exact] : quoteSources(exact, quote, records);
  const previous = previousRecords.find(row => row.id === id);
  let candidates;
  if (previous) {
    // Re-anchor a changed SRC only in the same parent, never by a coincidental quotation elsewhere.
    candidates = records.filter(row => sameParent(previous, row));
  } else if (id) return [];
  else if (plain(citation) && quote) {
    // Legacy sources may name a real document path/locator, but not an unknown evidence packet.
    candidates = records.filter(row => {
      if (citation.folderId && citation.folderId !== row.folderId) return false;
      if (citation.sourceId && citation.sourceId !== row.sourceId) return false;
      if (citation.fileSha256 && citation.fileSha256 !== row.fileSha256) return false;
      const locator = citation.locator || citation.source;
      return !!(locator && [row.locator, row.source].includes(locator) || citation.path && citation.path === row.relativePath);
    });
  } else if (plain(citation) && citation.sha256) {
    candidates = records.filter(row => [row.image, ...(row.images || [])].some(image => image && image.sha256 === citation.sha256 && (!citation.path || [image.path, image.local_path].includes(citation.path))));
    return candidates;
  } else return [];
  const matches = candidates.flatMap(row => quoteSources(row, quote, records));
  // Same display names without a document identity are ambiguous, not trusted matches.
  if (new Set(matches.map(parentKey)).size > 1) return [];
  return [...new Map(matches.map(row => [row.id, row])).values()];
}
function resolvePrior(row, records, previousRecords) {
  const sources = citations(row);
  if (!sources.length) return { records: [], reason: '旧记录没有可核对的来源，需明确保留、更新或移除。' };
  const groups = sources.map(source => resolveCitation(source, records, previousRecords));
  if (groups.some(group => !group.length)) return { records: [], reason: '旧来源不在当前证据中或引文已经变化，不能按文件名猜测关联。' };
  return { records: [...new Map(groups.flat().map(row => [row.id, row])).values()] };
}
function rowsOf(bundle, role) {
  const [key] = ROLES[role];
  return Array.isArray(bundle?.[role]?.[key]) ? bundle[role][key] : [];
}

/** Context only: never seed immutable mergePages with this output. User revisions may update old IDs. */
function priorPacketContext(previous, packetRecords, records = packetRecords, { previousRecords = [] } = {}) {
  const packetIds = new Set(packetRecords.map(row => row.id));
  const priorMatching = {}, unresolved = [], matchedIds = [];
  for (const [role, [key, idKey]] of Object.entries(ROLES)) {
    const matched = [];
    for (const row of rowsOf(previous, role)) {
      const resolved = resolvePrior(row, records, previousRecords);
      if (resolved.reason) unresolved.push({ role, id: row[idKey], record: structuredClone(row), reason: resolved.reason });
      else if (resolved.records.some(source => packetIds.has(source.id))) {
        matched.push(structuredClone(row));
        matchedIds.push({ role, id: row[idKey], sourceIds: resolved.records.map(source => source.id) });
      }
    }
    if (matched.length) priorMatching[role] = { [key]: matched };
  }
  // Common fields are shown on the first packet by the caller, not frozen or silently copied forward.
  const product = previous?.product_master || {};
  const priorCommon = Object.fromEntries(Object.entries(product).filter(([key]) => !['facts', 'evidence_views'].includes(key)).map(([key, value]) => [key, structuredClone(value)]));
  const visibleImages = packetRecords.flatMap(row => [row.image, ...(row.images || [])]).filter(Boolean);
  const factEvidence = (priorMatching.product_master?.facts || []).flatMap(row => Array.isArray(row.evidence) ? row.evidence : []);
  const evidenceViews = (product.evidence_views || []).filter(view => [...visibleImages, ...factEvidence].some(evidence => plain(evidence) && (evidence.view_id && evidence.view_id === view.view_id || evidence.sha256 && evidence.sha256 === view.sha256 && (!evidence.path || evidence.path === view.path))));
  if (evidenceViews.length) priorMatching.product_master = { ...priorMatching.product_master, evidence_views: structuredClone(evidenceViews) };
  return { priorMatching, priorCommon: { product_master: priorCommon }, unresolved, matchedIds };
}

function contentKey(row, idKey) {
  return stable(Object.fromEntries(Object.entries(row).filter(([key]) => ![idKey, 'source', 'evidence', 'status', 'diagnosis'].includes(key))));
}
function validRemoval(change, records) {
  if (!change || change.action !== 'remove' || typeof change.reason !== 'string' || !change.reason.trim()) return false;
  const source = records.find(row => row.id === change.source_id);
  return source?.kind === 'user_request' && quoteSources(source, change.quote, records).length > 0;
}

/** No record can disappear or be renamed without an explicit, source-bound removal. Same-ID edits are allowed. */
function assertStableIds(previous, next, records, changes = [], { previousRecords = [] } = {}) {
  if (!Array.isArray(changes)) throw new Error('旧记录变更说明必须是数组。');
  const audit = { preserved: [], updated: [], removed: [], unresolved: [] };
  const known = new Set();
  for (const [role, [, idKey]] of Object.entries(ROLES)) {
    const priorRows = rowsOf(previous, role), nextRows = rowsOf(next, role), priorIds = new Set(priorRows.map(row => row[idKey]));
    const nextIds = new Set();
    for (const row of nextRows) {
      if (!row[idKey] || nextIds.has(row[idKey])) throw new Error('控制记录 ID 缺失或重复：' + role + ' ' + row[idKey]);
      nextIds.add(row[idKey]);
    }
    for (const row of priorRows) {
      const recordId = row[idKey], identity = role + ':' + recordId;
      known.add(identity);
      const resolved = resolvePrior(row, records, previousRecords);
      const sourceIds = new Set(resolved.records.map(source => source.id));
      const replacements = nextRows.filter(candidate => !priorIds.has(candidate[idKey]) && contentKey(candidate, idKey) === contentKey(row, idKey) && resolvePrior(candidate, records, previousRecords).records.some(source => sourceIds.has(source.id)));
      if (replacements.length) throw new Error('未变化的旧记录不得重命名：' + identity + ' → ' + replacements[0][idKey]);
      const sameId = nextRows.find(candidate => candidate[idKey] === recordId);
      const resolutions = changes.filter(change => change?.role === role && change.id === recordId);
      if (resolutions.length > 1) throw new Error('旧记录含重复变更说明：' + identity);
      if (sameId) {
        if (resolutions.length) throw new Error('声明移除的旧记录仍存在：' + identity);
        audit[contentKey(row, idKey) === contentKey(sameId, idKey) ? 'preserved' : 'updated'].push({ role, id: recordId });
      } else if (validRemoval(resolutions[0], records)) audit.removed.push({ role, id: recordId, source_id: resolutions[0].source_id });
      else {
        if (resolved.reason) audit.unresolved.push({ role, id: recordId, reason: resolved.reason });
        throw Object.assign(new Error('旧记录缺失，必须沿用原 ID 更新或引用当前用户要求明确移除：' + identity), { unresolved: audit.unresolved });
      }
    }
  }
  for (const change of changes) if (!known.has(change?.role + ':' + change?.id)) throw new Error('变更说明引用未知旧记录：' + change?.id);
  return audit;
}

module.exports = { priorPacketContext, assertStableIds };
