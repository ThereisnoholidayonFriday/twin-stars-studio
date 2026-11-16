// Resolve every asserted fact edge to saved raw evidence. A pending edge is
// navigation only: no controls are bound until the final closed-graph check.
function verifyFactReferences(product, requirements, records, quoteRecords, options = {}) {
  const checks = [], raw = new Map(records.map(row => [row.id, row])), nodes = new Map();
  const error = (code, message, fact, trail = []) => Object.assign(new Error(message + '：' + (fact?.fact_id || trail[0] || '')), {
    category: 'validation', code, referenceRecovery: true, details: { id: fact?.fact_id, trail },
  });
  const fail = (code, message, fact, trail) => { throw error(code, message, fact, trail); };
  for (const [rows, idKey] of [[product.evidence_sources || [], 'evidence_id'], [product.evidence_views || [], 'view_id']]) for (const row of rows) {
    const key = row[idKey];
    if (!key) continue; // Unnamed inventory entries cannot be referenced by ID.
    if (nodes.has(key) || raw.has(key)) fail('FACT_REFERENCE_AMBIGUOUS', '产品证据 ID 重复或与原始来源冲突', null, [key]);
    nodes.set(key, row);
  }
  const refs = row => {
    const found = row.source ? [row.source] : [];
    for (const key of ['sources', 'evidence', 'evidence_ids']) {
      if (row[key] !== undefined && !Array.isArray(row[key])) fail('FACT_REFERENCE_FORMAT', '产品事实来源列表格式无效', row);
      found.push(...(row[key] || []));
    }
    return found;
  };
  const pending = (fact, key, trail, kind = 'evidence') => {
    if (options.allowUnresolved && typeof key === 'string' && key.trim() && !/^(SRC-|user_request$|user:task$)/.test(key)) {
      checks.push({ id: fact.fact_id, deferred: true, reference_id: key, kind, trail }); return [];
    }
    fail('FACT_REFERENCE_UNKNOWN', kind === 'requirement' ? '产品事实引用未知需求' : '产品事实引用未知来源', fact, trail);
  };
  const visit = (fact, reference, trail = [], inheritedQuote) => {
    const checkStart = checks.length;
    const key = typeof reference === 'string' ? reference : reference?.source_id || reference?.evidence_id || reference?.view_id || reference?.locator;
    const trace = [...trail, key];
    if (trace.length > 64) fail('FACT_REFERENCE_DEPTH', '产品事实证据链超过安全深度', fact, trace);
    if (typeof reference === 'object' && reference) {
      if (reference.source_scope === 'unresolved_context' && !options.unresolvedIds?.has(fact.fact_id)) fail('FACT_REFERENCE_CONTEXT', '未决问题上下文不能作为产品事实证据', fact, trace);
      const ids = [reference.source_id, reference.evidence_id, reference.view_id,
        (raw.has(reference.locator) || nodes.has(reference.locator) || /^(SRC-|user_request$|user:task$)/.test(reference.locator || '')) ? reference.locator : undefined].filter(Boolean);
      if (new Set(ids).size > 1) fail('FACT_REFERENCE_CONFLICT', '产品事实来源标识冲突', fact, trace);
    }
    const record = raw.get(key);
    const quote = (typeof reference === 'object' ? reference?.quote : undefined) ?? inheritedQuote;
    let leaves;
    if (record) {
      if (record.kind === 'source_metadata') fail('FACT_REFERENCE_METADATA', '产品事实不能引用定位元数据作为正文', fact, trace);
      const expectedPath = options.sourcePaths?.get(key);
      if (reference?.path && expectedPath && reference.path !== expectedPath) fail('FACT_REFERENCE_PATH', '产品事实来源路径与 SRC 不一致', fact, trace);
      for (const field of ['fileSha256', 'file_sha256']) if (reference?.[field] && reference[field] !== record.fileSha256) fail('FACT_REFERENCE_HASH', '产品事实原文件哈希不一致', fact, trace);
      if (record.kind === 'user_request') {
        if (typeof quote !== 'string' || !quote.trim()) fail('FACT_REFERENCE_QUOTE', '用户事实引用缺少逐字引文', fact, trace);
        const ranges = options.userRanges?.get(key);
        if (ranges && !options.unresolvedIds?.has(fact.fact_id) && !ranges.some(range => record.text.slice(range.start, range.end).includes(quote))) fail('FACT_REFERENCE_CONTEXT', '提问或模型说明不能作为用户事实证据', fact, trace);
      }
      leaves = [record];
    } else {
      if (trail.includes(key)) fail('FACT_REFERENCE_CYCLE', '产品事实证据引用形成循环', fact, trace);
      const node = nodes.get(key);
      if (!node) return pending(fact, key, trace);
      if (node.origin === 'agent_proposal') fail('FACT_REFERENCE_PROPOSAL', '模型建议不能充当已验证产品证据', fact, trace);
      const links = refs(node);
      if (!links.length && raw.has(node.source_id || node.locator)) links.push({ ...node, evidence_id: undefined, view_id: undefined });
      if (links.length) leaves = links.flatMap(link => visit(fact, link, trace, node.quote ?? quote));
      else {
        leaves = records.filter(row => row.kind !== 'source_metadata' && (node.view_id
          ? [row.image, ...(row.images || [])].filter(Boolean).some(image => node.path && node.sha256 && image.path === node.path && image.sha256 === node.sha256)
          : node.sha256 && row.fileSha256 === node.sha256 && (node.locator === row.locator || node.locator === row.source)));
        if (!leaves.length) fail('FACT_REFERENCE_UNBOUND', '产品事实证据未绑定已保存来源', fact, trace);
      }
      const deferred = checks.slice(checkStart).some(check => check.deferred);
      if (node.quote !== undefined && !deferred && (!leaves.length || !leaves.some(row => typeof node.quote === 'string' && node.quote.trim() && quoteRecords(row, node.quote).length))) fail('FACT_REFERENCE_QUOTE', '事实来源引文与保存的原文不一致', fact, trace);
    }
    const cited = quote === undefined ? leaves : typeof quote === 'string' && quote.trim() ? leaves.flatMap(row => quoteRecords(row, quote)) : [];
    if (quote !== undefined && !cited.length && !checks.slice(checkStart).some(check => check.deferred)) fail('FACT_REFERENCE_QUOTE', '事实来源引文与保存的原文不一致', fact, trace);
    if (cited.length) {
      if (['user_request', 'user_message'].includes(fact.origin) && cited.some(row => row.kind !== 'user_request')) fail('FACT_REFERENCE_ORIGIN', '用户事实不能改绑文件或图片来源', fact, trace);
      checks.push({ id: fact.fact_id, ...(record ? { source_id: record.id } : { evidence_id: key }), source_ids: [...new Set(cited.map(row => row.id))], quoteVerified: quote !== undefined,
        originalText: cited.every(row => ['original_text', 'user_request'].includes(row.kind)), trail: trace });
    }
    return cited;
  };
  for (const fact of product.facts || []) {
    if (fact.origin === 'agent_proposal') continue;
    const references = refs(fact);
    const ids = fact.requirement_ids?.length ? fact.requirement_ids : fact.requirement_id ? [fact.requirement_id] : [];
    if (!Array.isArray(ids)) fail('FACT_REFERENCE_FORMAT', '产品事实需求引用格式无效', fact);
    let deferred = false;
    for (const key of ids) {
      const requirement = requirements.get(key);
      if (!requirement) { pending(fact, key, [key], 'requirement'); deferred = true; }
      else if (requirement.origin !== 'agent_proposal') references.push(requirement.source);
    }
    // Preserve the legacy literal-text route; it does not create new approval.
    if (!references.length && ['user_document', 'user_message', 'user_file'].includes(fact.origin) && typeof fact.text === 'string' && fact.text.trim()) {
      const requirement = [...requirements.values()].find(row => ['user_document', 'user_message', 'user_file'].includes(row.origin) && row.text?.includes(fact.text));
      if (requirement) references.push(requirement.source);
      else { const user = records.find(row => row.kind === 'user_request' && row.text.includes(fact.text)); if (user) references.push({ locator: user.id, quote: fact.text }); }
    }
    if (!references.length && !deferred) fail('FACT_REFERENCE_MISSING', '产品事实缺少可追溯来源', fact);
    for (const reference of references) visit(fact, reference);
  }
  return checks;
}
module.exports = { verifyFactReferences };
