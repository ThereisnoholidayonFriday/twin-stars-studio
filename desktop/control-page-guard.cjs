const path = require('node:path');
const { atomic, read, hash } = require('./service-storage.cjs');
const { initialGuard } = require('./control-progress.cjs');

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

// Display names, test timestamps and model entry IDs do not create a new inference capability.
function modelVersion(model = {}) {
  return { baseUrl: String(model.baseUrl || '').replace(/\/+$/, ''), modelId: String(model.modelId || '').trim(),
    protocol: model.protocol || 'openai', chatPath: String(model.chatPath || '').trim(), maxOutputTokens: model.maxOutputTokens || null };
}
function guardIdentity(kind, scope, model) { return hash(JSON.stringify(canonical([kind, scope, modelVersion(model)]))); }

// Repair responses have separate content caches, but all spend against this stable
// evidence/role ledger. Import each old cache only once, including invalid pages.
async function loadPageGuard(file, checkpointId, state = {}) {
  const identity = path.basename(file, '.json');
  const saved = await read(file);
  let guard = saved || { ...initialGuard(), version: 2, legacyImports: {} };
  guard.legacyImports ||= {};
  if (state.guardId !== identity && !Object.hasOwn(guard.legacyImports, checkpointId)) {
    const legacy = initialGuard({ ...state, result: state.result ?? state.merged });
    const calls = Math.max(Number(state.page) || 0, Number(legacy.calls) || 0);
    guard = { ...guard, calls: guard.calls + calls, noProgress: Math.max(guard.noProgress, legacy.noProgress),
      signatures: [...new Set([...guard.signatures, ...legacy.signatures])].slice(-80),
      cursors: [...new Set([...guard.cursors, ...legacy.cursors])].slice(-80),
      ...(legacy.stopped ? { stopped: legacy.stopped } : {}), legacyImports: { ...guard.legacyImports, [checkpointId]: calls } };
    await atomic(file, guard);
  } else if (!saved) {
    // A page may have committed after the guard was lost. Never reset that count.
    guard = { ...initialGuard({ ...state, result: state.result ?? state.merged }), version: 2, legacyImports: {} };
    guard.calls = Math.max(guard.calls, Number(state.page) || 0);
    await atomic(file, guard);
  }
  return guard;
}
async function savePageGuard(file, guard) { await atomic(file, guard); }

module.exports = { guardIdentity, loadPageGuard, savePageGuard, modelVersion };
