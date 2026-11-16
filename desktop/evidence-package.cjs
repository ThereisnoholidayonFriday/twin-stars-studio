const { hash } = require('./service-storage.cjs');
const { splitMaterialText } = require('./material-text.cjs');
const VERSION = 'source-evidence-1';
const FACT_ROLES = ['product_master', 'requirements', 'copy_master'];
const sourceKey = row => JSON.stringify([row.folderId || null, row.version || null, row.fileSha256 || null, row.sourceId || null, row.relativePath || null, row.locator || row.source || null, row.parentSourceStart ?? row.sourceStart ?? null, row.metadataType || null, row.metadataHash || null]);
const sourceFields = row => Object.fromEntries(['materialRole', 'fileId', 'folderId', 'sourceId', 'version', 'fileSha256', 'relativePath', 'locator'].filter(key => row[key] !== undefined).map(key => [key, row[key]]));
function imageSources(image) {
  const metadata = sourceFields(image);
  const own = Object.keys(metadata).length ? { ...metadata, locator: image.locator || image.name } : image.name;
  return [...(image.sources || []), ...(!image.sources?.length || Object.keys(metadata).length ? [own] : [])].filter(Boolean);
}
function sameSource(row, source) {
  if (typeof source === 'string') return !row.folderId && !row.sourceId && source === (row.locator || row.source);
  if (!source || typeof source !== 'object') return false;
  if (row.folderId && source.folderId && row.folderId !== source.folderId || row.version && source.version && row.version !== source.version || row.fileSha256 && source.fileSha256 && row.fileSha256 !== source.fileSha256) return false;
  if (row.sourceId && source.sourceId) return row.sourceId === source.sourceId;
  // A locator alone is useful for old projects, but never overrides a known
  // conflicting folder/version/parent identity.
  return (source.locator || source.source || source.name) === (row.locator || row.source);
}

/** Originals and observations are separate. A short overview never replaces either. */
function evidenceRecords(sourceTexts = [], notes = [], images = [], prompt = '') {
  const records = [];
  const add = (row, text, limit = 2400) => {
    const rawStart = Number.isInteger(row.sourceStart) && row.sourceStart >= 0 ? row.sourceStart : undefined;
    if (rawStart !== undefined) row = { ...row, parentSourceStart: rawStart };
    const append = part => {
      const id = 'SRC-' + hash([VERSION, row.kind, sourceKey(row), row.image || row.images || null, part.start, part.text]).slice(0, 20);
      const record = { ...row, id, start: part.start, end: part.end, ...(rawStart !== undefined ? { sourceStart: rawStart + part.start, sourceEnd: rawStart + part.end } : {}), text: part.text, textHash: hash(part.text) };
      // JSON escapes can make a short source much larger than its character
      // count. Split content only, never silently truncate source metadata.
      if (JSON.stringify(record).length > 8000 && part.text.length > 2) {
        for (const child of splitMaterialText(part.text, Math.max(2, Math.floor(part.text.length / 2)))) append({ ...child, start: part.start + child.start, end: part.start + child.end });
      } else records.push(record);
    };
    for (const part of splitMaterialText(String(text || ''), limit)) append(part);
  };
  const addLocations = row => {
    // Locations describe the original file, not positions in the model's note.
    // Store them once as lossless, bounded index records instead of repeating
    // an unbounded line/page list on every observation or text fragment.
    if (Array.isArray(row.locations) && row.locations.length) add({ kind: 'source_metadata', metadataType: 'locations', metadataEncoding: 'json', metadataHash: hash(row.locations), source: row.locator || row.source || row.relativePath || '项目资料', ...sourceFields(row) }, JSON.stringify(row.locations));
  };
  for (const row of sourceTexts) {
    add({ kind: 'original_text', source: row.source || row.locator || row.relativePath || '项目资料', ...sourceFields(row), ...(Number.isInteger(row.sourceStart ?? row.offset) && (row.sourceStart ?? row.offset) >= 0 ? { sourceStart: row.sourceStart ?? row.offset } : {}) }, row.text);
    addLocations(row);
  }
  for (const row of notes) {
    if (row.source === '用户项目任务') continue;
    let matching = images.filter(image => imageSources(image).some(source => sameSource(row, source)));
    // Legacy checkpoints contain only names. Match only unqualified sources;
    // an explicit conflicting folder or version must never fall back to name.
    if (!matching.length) matching = images.filter(image => imageSources(image).some(source => typeof source === 'string' && source === (row.locator || row.source)));
    const imageRefs = matching.map(image => ({ view_id: image.view_id, path: image.path || image.local_path, sha256: image.sha256, ...(image.materialRole ? { materialRole: image.materialRole } : {}) }));
    add({ kind: matching.length ? 'visual_observation' : 'observation', source: row.locator || row.source || '项目资料', ...sourceFields(row),
      ...(imageRefs.length === 1 ? { image: imageRefs[0] } : imageRefs.length ? { images: imageRefs } : {}) }, typeof row.note === 'string' ? row.note : JSON.stringify(row.note), 3000);
    addLocations(row);
  }
  if (prompt) add({ kind: 'user_request', source: 'user:task' }, prompt);
  return [...new Map(records.map(row => [row.id, row])).values()];
}
function evidencePackets(records, limit = 9000) {
  const packets = []; let rows = [];
  const packetSize = rows => JSON.stringify({ id: '0'.repeat(64), records: rows }).length;
  for (const row of records) {
    if (rows.length && packetSize([...rows, row]) > limit) { packets.push(rows); rows = []; }
    if (packetSize([row]) > limit) throw new Error('单条来源记录超过资料包上限：' + row.source);
    rows.push(row);
  }
  if (rows.length) packets.push(rows);
  return packets.map(rows => ({ id: hash([VERSION, rows]), records: rows }));
}
function sourceOverview(records) {
  const sources = [...new Set(records.map(row => row.source))];
  return `本地证据包 ${VERSION}：${records.length} 条来源记录。原文与观察独立保存，摘要不是原文。\n` + sources.map(source => '- ' + source).join('\n');
}
function mergeImageSources(images) {
  const grouped = new Map();
  for (const [index, image] of images.entries()) {
    const key = image.sha256 || Symbol(index), old = grouped.get(key);
    const sources = [...(old ? imageSources(old) : []), ...imageSources(image)];
    const roles = [...new Set([...(old?.materialRoles || (old?.materialRole ? [old.materialRole] : [])), ...(image.materialRole ? [image.materialRole] : [])])];
    grouped.set(key, { ...(old || image), ...(roles.length ? { materialRoles: roles, materialRole: roles.includes('product') ? 'product' : roles.find(role => role !== 'unspecified') || 'unspecified' } : {}), sources: [...new Map(sources.map(source => [JSON.stringify(source), source])).values()] });
  }
  // Preserve the old single-source shape for existing projects and checkpoints.
  return [...grouped.values()].map(image => image.sources.length === 1 && image.sources[0] === image.name ? Object.fromEntries(Object.entries(image).filter(([key]) => key !== 'sources')) : image);
}
function assertProductReferenceRoles(images, product) {
  const nonProduct = new Set((images || []).filter(image => image.materialRole !== 'product' && (image.materialRoles || [image.materialRole]).some(role => ['reference', 'training', 'custom'].includes(role))).map(image => image.sha256));
  if (product?.evidence_views?.some(view => nonProduct.has(view.sha256))) throw new Error('参考图、培训或自定义图片不能充当产品身份；请依据产品图修正 evidence_views');
}
function verifyEvidenceCoverage(records, coverage, bundle, options = {}) {
  return require('./source-coverage.cjs').normalizeCoverage(records, coverage, bundle, options);
}
function verifySourceQuotes(bundle, records, options = {}) {
  const byId = new Map(records.map(row => [row.id, row]));
  const checks = [], proposed = [];
  function sourceLocations(source) {
    if (!source) return [];
    const locations = [...(source.locations || [])], groups = new Map();
    for (const row of records) {
      if (row.kind !== 'source_metadata' || row.metadataType !== 'locations' || row.metadataEncoding !== 'json' || !sameSource(row, source)) continue;
      const key = row.metadataHash;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const [expectedHash, parts] of groups) {
      let text = '', end = 0;
      for (const part of parts.sort((a, b) => a.start - b.start)) {
        if (part.start < end) continue;
        if (part.start !== end || part.end - part.start !== part.text.length) break;
        text += part.text; end = part.end;
      }
      try { const parsed = JSON.parse(text); if (Array.isArray(parsed) && hash(parsed) === expectedHash) locations.push(...parsed); } catch {}
    }
    const start = source.sourceStart ?? source.start, end = source.sourceEnd ?? source.end;
    return [...new Map(locations.filter(item => !Number.isInteger(item.offset) || !Number.isInteger(item.end) || !Number.isInteger(start) || !Number.isInteger(end) || item.offset < end && item.end > start).map(item => [JSON.stringify(item), item])).values()];
  }
  function mismatch(message, row, source, comparedField = 'source.quote') {
    const comparison = require('./quote-diagnostics.cjs').quoteDifference(comparedField === 'text' ? row.source?.quote : source?.text, comparedField === 'text' ? row.text : row.source?.quote);
    const { expected, actual, firstDifference, expectedStart, sourceExcerpt, ...comparisonDetails } = comparison;
    const quoteStart = comparedField === 'text' ? (source?.text || '').indexOf(row.source?.quote || '') : 0;
    const differenceSourceOffset = expectedStart !== null && quoteStart >= 0 && source ? (source.sourceStart ?? source.start ?? 0) + quoteStart + expectedStart + firstDifference : null;
    let locations = sourceLocations(source);
    const preciseLocations = differenceSourceOffset === null ? [] : locations.filter(item => Number.isInteger(item.offset) && Number.isInteger(item.end) && item.offset <= differenceSourceOffset && differenceSourceOffset < item.end);
    if (preciseLocations.length) locations = preciseLocations;
    const details = { id: row.copy_id || row.requirement_id, sourceId: source?.id || row.source?.source_id || row.source?.locator,
      file: source?.relativePath || source?.source || source?.fileId, locator: source?.locator, locations: locations.slice(0, 100), locationCount: locations.length, locationsTruncated: locations.length > 100,
      sourceReference: row.source?.path, sourceStart: source?.sourceStart, sourceEnd: source?.sourceEnd,
      expected: expected.slice(0, 12000), actual: actual.slice(0, 12000), quote: row.source?.quote,
      comparedField, firstDifference, expectedStart, differenceSourceOffset, ...comparisonDetails,
      sourceExcerpt: sourceExcerpt.slice(0, 12000), recordText: row.text, truncated: expected.length > 12000 || actual.length > 12000 || sourceExcerpt.length > 12000,
      instruction: `只修复该来源关联条目的 ${comparedField}；recordText 是需求解释，不能用它替代引文。expected 仅为定位上下文，不代表整条需求语义已证实；没有唯一定位时不得猜测。逐字保留原句、数字、单位和换行，修复后重新执行同一严格校验。` };
    return Object.assign(new Error(message + '：' + details.id + '；来源：' + (details.file || details.sourceId) + (details.locator ? ' · ' + details.locator : '')), { category: 'validation', code: 'COPY_SOURCE_MISMATCH', details });
  }
  const quoteRecords = (source, quote) => {
    if (!['original_text', 'user_request', 'observation', 'visual_observation'].includes(source.kind)) return [];
    // Real file offsets permit quotes across both package and parent-cache
    // boundaries. Without real offsets only this exact parent can be joined.
    const absolute = source.kind === 'original_text' && source.fileSha256 && Number.isInteger(source.sourceStart) && Number.isInteger(source.sourceEnd);
    const fileKey = row => JSON.stringify([row.folderId || null, row.version || null, row.fileSha256, row.relativePath || row.fileId || null]);
    const start = row => absolute ? row.sourceStart : row.start;
    const finish = row => absolute ? row.sourceEnd : row.end;
    const candidates = records.filter(row => row.kind === source.kind && (absolute ? fileKey(row) === fileKey(source) && Number.isInteger(row.sourceStart) && Number.isInteger(row.sourceEnd) : sourceKey(row) === sourceKey(source)) && start(row) >= start(source)).sort((a, b) => start(a) - start(b));
    let text = '', end = start(source); const joined = [];
    for (const row of candidates) {
      if (start(row) < end) continue; // duplicate overlapping input, already read
      if (start(row) !== end || finish(row) - start(row) !== row.text.length) break;
      joined.push(row); text += row.text; end = finish(row);
    }
    const offset = text.indexOf(quote);
    return offset >= 0 && offset < source.text.length ? joined.filter(row => start(row) < start(source) + offset + quote.length && finish(row) > start(source) + offset) : [];
  };
  for (const [role, key] of [['requirements', 'requirements'], ['copy_master', 'entries']]) {
    for (const row of bundle[role]?.[key] || []) {
      if (row.origin === 'agent_proposal') continue;
      const sourceId = row.source?.source_id || row.source?.locator;
      const source = byId.get(sourceId);
      if (!source || source.kind === 'source_metadata') throw mismatch('资料要求或文案缺少有效来源 ID', row, source);
      const quote = row.source?.quote;
      const cited = typeof quote === 'string' && quote.trim() ? quoteRecords(source, quote) : [];
      if (!cited.length) throw mismatch('来源引文与保存的原文不一致', row, source);
      const exact = ['original_text', 'user_request'].includes(source.kind);
      if (role === 'copy_master' && (typeof row.text !== 'string' || !row.text.trim() || exact && !quote.includes(row.text))) throw mismatch('准确文案与来源原句不一致', row, source, 'text');
      if (role === 'copy_master' && !exact) proposed.push(row);
      checks.push({ id: row.copy_id || row.requirement_id, source_id: source.id, source_ids: cited.map(row => row.id), quoteVerified: true, originalText: exact, ...(role === 'copy_master' && !exact ? { requiresVisualConfirmation: true } : {}) });
    }
  }
  const product = bundle.product_master || {};
  const requirements = new Map((bundle.requirements?.requirements || []).map(row => [row.requirement_id, row]));
  checks.push(...require('./fact-reference-graph.cjs').verifyFactReferences(product, requirements, records, quoteRecords, options));
  for (const row of proposed) row.status = 'proposed';
  return checks;
}
const ROLE_DEPENDENCIES = {
  product_master: [], requirements: ['product_master'], copy_master: ['requirements'],
  research: ['product_master', 'requirements'], aesthetics: ['research', 'product_master'],
  directions: ['product_master', 'requirements', 'research', 'aesthetics'], typography: ['copy_master', 'directions'],
  plan: ['product_master', 'requirements', 'copy_master', 'directions', 'typography', 'research'],
  cast_presence: ['product_master', 'requirements', 'directions', 'plan'], scene_truth: ['product_master', 'requirements', 'directions', 'plan', 'cast_presence'], physical_logic: ['product_master', 'requirements', 'plan', 'cast_presence', 'scene_truth'],
  prompt_source: ['product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'cast_presence', 'scene_truth', 'physical_logic'],
  revision_ledger: ['prompt_source', 'plan'], prompt_package: ['plan', 'prompt_source'],
};
function roleContext(role, controls) {
  return Object.fromEntries(['policy', ...(ROLE_DEPENDENCIES[role] || [])].filter(key => controls[key]).map(key => [key, controls[key]]));
}
module.exports = { assertProductReferenceRoles, VERSION, FACT_ROLES, evidenceRecords, evidencePackets, sourceOverview, mergeImageSources, verifyEvidenceCoverage, verifySourceQuotes, roleContext };
