const { hash } = require('./service-storage.cjs');
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => hash(JSON.stringify(canonical(value)));
const stop = (code, message) => Object.assign(new Error(message), { category: 'validation', code });
// Cursor text and coverage explanations are navigation metadata, never output progress.
function contentDigest(value) { return digest(Object.fromEntries(Object.entries(value || {}).filter(([key]) => !key.startsWith('_')))); }
function initialGuard(state = {}, limit = 40) {
  return { version: 1, limit, calls: Number(state.page || 0), noProgress: 0, signatures: [contentDigest(state.result)], cursors: [], ...state.guard };
}
function reservePage(state) {
  const guard = initialGuard(state);
  if (guard.stopped || guard.calls >= guard.limit) throw stop(guard.stopped || 'CONTROL_PAGE_LIMIT', '资料控制已达到持久分页或无进展上限，已停止新增调用。请检查具体错误并更新相关资料或模型配置；普通继续不会清零次数。');
  return { ...guard, calls: guard.calls + 1 };
}
function observePage(state, next, cursor, done) {
  const guard = initialGuard(state), signature = contentDigest(next);
  const repeated = signature === contentDigest(state.result) || guard.signatures.includes(signature);
  const cursorCycle = !!cursor && guard.cursors.includes(cursor);
  const noProgress = !done && (repeated || cursorCycle) ? guard.noProgress + 1 : 0;
  const updated = { ...guard, noProgress, signatures: [...new Set([...guard.signatures, signature])].slice(-80), cursors: [...guard.cursors, cursor || ''].slice(-80) };
  if (noProgress >= 3) updated.stopped = 'CONTROL_NO_PROGRESS';
  return { guard: updated, progress: done || !repeated && !cursorCycle };
}
function pageContext(state, maxCharacters = 180000) {
  const result = JSON.stringify(state.result || {});
  if (result.length > maxCharacters) throw stop('CONTROL_CONTEXT_LIMIT', '当前资料包控制正文超出上下文上限，已停止而非仅发送 ID。请缩小相关资料包或使用更大上下文配置。');
  return result;
}
module.exports = { initialGuard, reservePage, observePage, pageContext, contentDigest };
