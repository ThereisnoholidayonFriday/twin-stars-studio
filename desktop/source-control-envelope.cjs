const { isDeepStrictEqual } = require('node:util');

const VERSION = 'control-header-contract-3';
const { resolveProductDescription } = require('./description-control.cjs');
const ROLES = new Set(['product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'prompt_source', 'revision_ledger', 'prompt_package', 'policy', 'cast_presence', 'scene_truth', 'physical_logic']);
const PRODUCT_FIELDS = ['product_id', 'brand_id', 'product_category'];
const absent = value => value == null || typeof value === 'string' && !value.trim();
function failure(role, field, before, owner, code) {
  return Object.assign(new Error(`控制公共头${code === 'CONTROL_HEADER_TYPE' ? '类型错误' : '发生冲突'}：${role}.${field}；已保留原响应，请核对身份与资料`), {
    category: 'validation', code, referenceRecovery: true,
    details: { contract: VERSION, role, field, before, owner, bodyChanged: false },
  });
}

// Only declared root metadata is handled here. Missing/null/blank means "no
// assertion", never "replace the accepted identity". Runtime owns project and
// schema; the first non-empty accepted product value owns its product header.
// Category is a descriptive label, not an identity key. Evidence-backed label
// variants have a separate audit; they never overwrite facts or approvals.
function normalizeControlEnvelope(bundle, prior = {}, authority = {}) {
  const repairs = [], priorRepairs = [];
  const runtime = { schema_version: authority.schemaVersion, project_id: authority.projectId };
  function normalize(input, owners, audit, side) {
    const result = structuredClone(input);
    for (const [role, doc] of Object.entries(result)) {
      if (!ROLES.has(role)) continue;
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw failure(role, '$', doc, undefined, 'CONTROL_HEADER_TYPE');
      for (const field of ['schema_version', 'project_id', ...(role === 'product_master' ? PRODUCT_FIELDS : [])]) {
        const before = doc[field], accepted = owners[role]?.[field], trusted = runtime[field];
        for (const value of [before, accepted, trusted]) if (value != null && typeof value !== 'string') throw failure(role, field, before, accepted, 'CONTROL_HEADER_TYPE');
        const owner = !absent(trusted) ? trusted : !absent(accepted) ? accepted : undefined;
        if (!absent(before) && owner !== undefined && before !== owner) {
          if (role !== 'product_master' || field !== 'product_category') throw failure(role, field, before, owner, 'CONTROL_HEADER_CONFLICT');
          const variant = resolveProductDescription(before, owner, { prior: owners[role], incoming: doc, records: authority.descriptionRecords || [] });
          doc[field] = owner;
          audit.push({ rule: 'product-description-variant', version: VERSION, side, role, field, beforePresent: true, before, afterPresent: true, after: owner, authority: 'source-description-contract', variant });
          continue;
        }
        const after = absent(before) ? owner : before;
        if (after === undefined) delete doc[field]; else doc[field] = after;
        if (!isDeepStrictEqual(before, after) || Object.hasOwn(input[role], field) && after === undefined) audit.push({
          rule: 'control-header-no-assertion', version: VERSION, side, role, field,
          beforePresent: Object.hasOwn(input[role], field), before: before ?? null,
          afterPresent: after !== undefined, after: after ?? null,
          authority: !absent(trusted) ? 'runtime' : !absent(accepted) ? 'accepted-page' : 'unresolved',
        });
      }
    }
    return result;
  }
  const canonicalPrior = normalize(prior, {}, priorRepairs, 'prior');
  const result = normalize(bundle, canonicalPrior, repairs, 'incoming');
  return { result, prior: canonicalPrior, repairs, priorRepairs };
}

// Kept for old callers. The same contract also applies to non-source roles.
const normalizeSourceEnvelope = normalizeControlEnvelope;
module.exports = { VERSION, normalizeControlEnvelope, normalizeSourceEnvelope };
