// Merge bounded model-authored pages without permitting a later page to rewrite
// an earlier fact, ID, approval, or scalar. Nothing is bound until all pages finish.
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value;
const stable = value => JSON.stringify(canonical(value));
function conflict(location, left, right, key) {
  const changedFields = left && right && typeof left === 'object' && typeof right === 'object'
    ? [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(field => stable(left[field]) !== stable(right[field])) : [];
  return Object.assign(new Error(key ? '分页重复ID内容冲突：' + location + ' ' + key : '分页控制字段发生冲突：' + location), {
    category: 'validation', code: key ? 'CONTROL_RECORD_CONFLICT' : 'CONTROL_FIELD_CONFLICT', referenceRecovery: true,
    details: { ...require('./conflict-diagnostics.cjs').comparison(left, right), location, ...(key ? { identity: key } : {}), changedFields, decision: 'preserve-accepted-and-incoming', bodyChanged: false },
  });
}
function validateKeys(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('控制文件含非法字段：' + key);
    validateKeys(child);
  }
}
const identity = (value, location) => {
  const key = { assets:'asset_id',asset_layers:'asset_id',requirements:'requirement_id',entries:'copy_id',evidence_views:'view_id',evidence_sources:value?.evidence_id?'evidence_id':'source_id',facts:'fact_id',invariants:'invariant_id',unknown_regions:'unknown_id',forbidden_changes:'forbid_id',brand_rules:'rule_id',sources:'source_id',references:'reference_id',directions:'direction_id',profiles:'profile_id',revisions:'revision_id',coverage:'question_id' }[location.split('.').at(-1)];
  return key && value?.[key] ? key + ':' + value[key] : undefined;
};
function mergePages(left, right, location = '') {
  if (!location) validateKeys(right);
  if (left === undefined) return structuredClone(right);
  if (Array.isArray(left) && Array.isArray(right)) {
    const output = structuredClone(left);
    for (const row of right) {
      const key = identity(row, location), old = output.find(item => key ? identity(item, location) === key : stable(item) === stable(row));
      if (old !== undefined) { if (stable(old) !== stable(row)) throw conflict(location, old, row, key); }
      else output.push(structuredClone(row));
    }
    return output;
  }
  if (left && right && typeof left === 'object' && typeof right === 'object' && !Array.isArray(left) && !Array.isArray(right)) {
    const output = structuredClone(left);
    for (const [key,value] of Object.entries(right)) {
      if (['__proto__','constructor','prototype'].includes(key)) throw new Error('控制文件含非法字段：' + key);
      output[key] = mergePages(output[key],value,location+'.'+key);
    }
    return output;
  }
  if (stable(left) !== stable(right)) throw conflict(location, left, right);
  return left;
}
module.exports = {mergePages};
