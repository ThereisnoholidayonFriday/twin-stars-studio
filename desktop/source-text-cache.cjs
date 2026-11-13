const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { atomic, read, hash, id } = require('./service-storage.cjs');
const { unknownResult } = require('./run-failure.cjs');
const { SOURCE_PROTOCOL, parseSourceBatch } = require('./source-observer.cjs');
// All model adapters in one agent share ownership. The on-disk lock protects
// claim/authorization CAS across agents; it is never held during a model call.
const activeSources = new Map();
const recoveringLocks = new Map();
async function recoverDeadSourceLock(profile, key, probe = pid => process.kill(pid, 0)) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('资料锁标识无效');
  const lock = path.join(profile, 'material-cache-v2', 'text', key + '.lock');
  if (recoveringLocks.has(lock)) return recoveringLocks.get(lock);
  const work = (async () => {
    let record;
    try { record = await read(lock); } catch { return false; }
    if (!record || !Number.isSafeInteger(record.pid) || record.pid <= 0 || !/^[a-f0-9-]{36}$/.test(record.nonce || '') || !Number.isFinite(Date.parse(record.createdAt))) return false;
    try { await probe(record.pid); return false; } catch (error) { if (error.code !== 'ESRCH') return false; }
    // Never use age as authority. EPERM, a reused/live PID or an incomplete
    // receipt remains blocked. Re-read the nonce at this fixed path before
    // removing exactly the dead owner's lock, not the cache or any receipt.
    let current;
    try { current = await read(lock); } catch { return false; }
    if (current?.nonce !== record.nonce || current.pid !== record.pid || current.createdAt !== record.createdAt) return false;
    try { await fs.unlink(lock); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  })();
  recoveringLocks.set(lock, work);
  try { return await work; } finally { if (recoveringLocks.get(lock) === work) recoveringLocks.delete(lock); }
}
async function withSourceLock(profile, key, operation) {
  const lock = path.join(profile, 'material-cache-v2', 'text', key + '.lock');
  await fs.mkdir(path.dirname(lock), { recursive: true });
  let handle;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { handle = await fs.open(lock, 'wx'); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (await recoverDeadSourceLock(profile, key)) continue;
      if (attempt === 99) throw Object.assign(new Error('资料恢复操作正在处理，或上次恢复锁尚待核对；未追加模型请求'), { code: 'SOURCE_RECOVERY_LOCKED', category: 'storage' });
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  try { await handle.writeFile(JSON.stringify({ pid: process.pid, nonce: crypto.randomUUID(), createdAt: new Date().toISOString() })); await handle.sync(); return await operation(); }
  finally { await handle.close(); await fs.unlink(lock); }
}
const sourceFile = (profile, key) => path.join(profile, 'material-cache-v2', 'text', key + '.json');
const dependencyFile = (profile, runId, key) => path.join(profile, 'skill-runs', id(runId), 'source-dependencies', key + '.json');
async function projectFor(profile, runId, explicit) {
  if (explicit) return explicit;
  if (!runId) return undefined;
  const job = await read(path.join(profile, 'skill-runs', id(runId), 'studio-job.json'));
  return job?.project?.id || job?.projectId;
}
function dependencyState(saved) { return saved?.complete ? 'completed' : saved?.requestState || 'pending'; }
function sourceUnknown(saved, key, consumerRunId) {
  return Object.assign(new Error(`原资料文字请求结果待核对（所属任务 ${saved.runId}）；请在所属任务核对回执或授权重试。当前任务仅等待该共享结果，未自动重发`), {
    category: 'unknown_submit', code: 'TEXT_RESULT_UNKNOWN', requestId: saved.requestId,
    ownerRunId: saved.runId, ownerProjectId: saved.projectId, consumerRunId, sourceTextKey: key,
    recoveryOwnerOnly: true,
  });
}
async function recordDependency(profile, key, trace, saved = {}, onDependencyChange) {
  if (!trace.runId) return;
  const entry = { sourceTextKey: key, consumerRunId: trace.runId, consumerProjectId: await projectFor(profile, trace.runId, trace.projectId),
    ownerRunId: saved.runId, ownerProjectId: await projectFor(profile, saved.runId, saved.projectId), requestId: saved.requestId,
    state: dependencyState(saved), updatedAt: new Date().toISOString() };
  // This is a dependency, NOT an owner checkpoint. It cannot authorize replay.
  await atomic(dependencyFile(profile, trace.runId, key), entry);
  await atomic(path.join(profile, 'material-cache-v2', 'text-dependencies', key, id(trace.runId) + '.json'), entry);
  // UI notification failure cannot demote a committed model result to unknown.
  try { await onDependencyChange?.(entry); } catch { /* durable dependency remains queryable */ }
}
async function notifyDependencies(profile, key, saved, onDependencyChange) {
  const dir = path.join(profile, 'material-cache-v2', 'text-dependencies', key);
  for (const name of await fs.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
    if (!name.endsWith('.json')) continue;
    const previous = await read(path.join(dir, name));
    if (previous?.sourceTextKey === key && previous.consumerRunId) await recordDependency(profile, key, { runId: previous.consumerRunId, projectId: previous.consumerProjectId }, saved, onDependencyChange);
  }
}
async function listSourceDependencies(profile, runId) {
  const dir = path.join(profile, 'skill-runs', id(runId), 'source-dependencies');
  const result = [];
  for (const name of await fs.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const entry = await read(path.join(dir, name));
    if (entry?.consumerRunId !== runId || entry.sourceTextKey !== name.slice(0, -5)) continue;
    const shared = await read(sourceFile(profile, entry.sourceTextKey));
    // Completion may have committed immediately before notification was interrupted.
    result.push(shared ? { ...entry, ownerRunId: shared.runId, ownerProjectId: await projectFor(profile, shared.runId, shared.projectId), requestId: shared.requestId, state: dependencyState(shared) } : entry);
  }
  return result;
}
function waitForSource(pending, signal) {
  if (!signal?.addEventListener) return pending;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => { signal.removeEventListener('abort', abort); callback(value); };
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(value => finish(resolve, value), error => finish(reject, error));
  });
}

function createSourceText(profile, models, { onDependencyChange } = {}) {
  return async function sourceText(model, prompt, images = [], signal, progress, trace = {}) {
    const key = hash([SOURCE_PROTOCOL, model.id, model.baseUrl, model.modelId, model.protocol, model.chatPath || '', prompt, images.map(hash)]);
    const activeKey = path.resolve(profile) + ':' + key;
    // Calls from chat and the worker share the same committed pure-fact result.
    if (activeSources.has(activeKey)) {
      const pending = activeSources.get(activeKey);
      await recordDependency(profile, key, trace, await read(sourceFile(profile, key), {}), onDependencyChange);
      try { await waitForSource(pending, signal); }
      catch (error) {
        signal?.throwIfAborted?.();
        const saved = await read(sourceFile(profile, key), {});
        await recordDependency(profile, key, trace, saved, onDependencyChange);
        if (['requesting', 'unknown', 'retry_authorized'].includes(saved.requestState)) throw sourceUnknown(saved, key, trace.runId);
        throw error;
      }
      signal?.throwIfAborted?.();
    }
    const work = (async () => {
      signal?.throwIfAborted?.();
      const file = sourceFile(profile, key);
      let saved = await read(file, {});
      if (!saved.requestId && trace.runId) {
        const dependency = await read(dependencyFile(profile, trace.runId, key));
        if (dependency?.ownerRunId && dependency.sourceTextKey === key) {
          const owner = await read(path.join(profile, 'skill-runs', id(dependency.ownerRunId), 'checkpoints', key + '.json'));
          if (owner?.sourceTextKey === key && owner.requestId) { saved = owner; await atomic(file, saved); }
          else if (['requesting', 'unknown', 'retry_authorized'].includes(dependency.state)) throw sourceUnknown({ runId: dependency.ownerRunId, projectId: dependency.ownerProjectId, requestId: dependency.requestId }, key, trace.runId);
        }
      }
      if (!saved.requestId && trace.runId) {
        const local = await read(path.join(profile, 'skill-runs', id(trace.runId), 'checkpoints', key + '.json'));
        if (local?.sourceTextKey === key && local.requestId) {
          // The run-local receipt survives profile copies that omit derived
          // caches. Missing shared cache never authorizes replay of an unknown.
          saved = local; await atomic(file, saved);
        }
      }
      await recordDependency(profile, key, trace, saved, onDependencyChange);
      const finishMarker = async text => {
        if (saved.runId) await atomic(path.join(profile, 'skill-runs', id(saved.runId), 'checkpoints', key + '.json'), { complete: true, text, digest: hash(text), runId: saved.runId, requestId: saved.requestId, requestState: 'completed', sourceTextKey: key });
      };
      const validateSaved = async text => {
        if (!prompt.startsWith(`资料逐图事实读取 ${SOURCE_PROTOCOL}。`)) return;
        try { parseSourceBatch(text, images.length); }
        catch (error) {
          const failed = { ...saved, complete: false, requestState: 'failed', rejectedResponseHash: hash(text) };
          await atomic(file, failed);
          if (saved.runId) await atomic(path.join(profile, 'skill-runs', id(saved.runId), 'checkpoints', key + '.json'), { ...failed, sourceTextKey: key });
          throw error;
        }
      };
      if (saved.complete) {
        if (typeof saved.text !== 'string' || saved.digest !== hash(saved.text)) throw Object.assign(new Error('已完成资料记录校验失败；请恢复本地记录，未重新调用模型'), { category: 'storage', code: 'SOURCE_CACHE_INVALID' });
        await validateSaved(saved.text);
        // A process may have exited between committing the shared result and
        // its run-local recovery marker.
        const marker = saved.runId && await read(path.join(profile, 'skill-runs', id(saved.runId), 'checkpoints', key + '.json'));
        if (marker && !marker.complete) await finishMarker(saved.text);
        await notifyDependencies(profile, key, saved, onDependencyChange);
        return saved.text;
      }
      if (['requesting', 'unknown'].includes(saved.requestState)) {
        const root = path.join(profile, 'skill-runs', id(saved.runId), 'text-results');
        let receipt = await read(path.join(root, id(saved.requestId) + '.json'));
        if (!receipt) {
          const part = await read(path.join(root, id(saved.requestId) + '-part.json'));
          if (part?.requestId === saved.requestId && part.outputTruncated === false) receipt = { complete: true, requestId: part.requestId, text: (saved.partialText || '') + part.text };
        }
        if (receipt?.complete && receipt.requestId === saved.requestId && typeof receipt.text === 'string' && receipt.text.trim()) {
          await validateSaved(receipt.text);
          saved = { ...saved, text: receipt.text, digest: hash(receipt.text), complete: true, requestState: 'completed' };
          await atomic(file, saved);
          await finishMarker(receipt.text);
          await notifyDependencies(profile, key, saved, onDependencyChange);
          return receipt.text;
        }
        throw sourceUnknown({ ...saved, projectId: await projectFor(profile, saved.runId, saved.projectId) }, key, trace.runId);
      }
      if (saved.requestState === 'retry_authorized' && saved.runId !== trace.runId) throw sourceUnknown(saved, key, trace.runId);
      const requestId = crypto.randomUUID(), runId = trace.runId || 'source-' + key.slice(0, 32);
      const marker = path.join(profile, 'skill-runs', id(runId), 'checkpoints', key + '.json');
      const state = { ...saved, requestId, runId, projectId: await projectFor(profile, runId, trace.projectId), requestState: 'requesting', updatedAt: new Date().toISOString() };
      await withSourceLock(profile, key, async () => {
        const current = await read(file, {});
        if (current.requestId !== saved.requestId || current.requestState !== saved.requestState || current.complete) throw Object.assign(new Error('共享资料请求已变化；请刷新当前状态，未追加模型请求'), { code: 'SOURCE_REQUEST_CHANGED', category: 'validation' });
        await atomic(marker, { ...state, sourceTextKey: key });
        await atomic(file, state);
      });
      await notifyDependencies(profile, key, state, onDependencyChange);
      let resultCommitted = false;
      try {
        const text = await models.text(model, prompt, images, signal, '', async event => {
          if (event.partialText) { state.partialText = event.partialText; state.parts = event.parts; await atomic(file, state); await atomic(marker, { ...state, sourceTextKey: key }); }
          await progress?.(event);
        }, saved, { ...trace, runId, callId: requestId, role: images.length ? 'vision' : 'analysis' });
        if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('资料读取没有返回正文'), { category: 'response' });
        if (prompt.startsWith(`资料逐图事实读取 ${SOURCE_PROTOCOL}。`)) parseSourceBatch(text, images.length);
        const completed = { ...state, complete: true, text, digest: hash(text), requestState: 'completed' };
        await atomic(file, completed);
        resultCommitted = true;
        await atomic(marker, { complete: true, text, digest: hash(text), runId, requestId, requestState: 'completed', sourceTextKey: key });
        await notifyDependencies(profile, key, completed, onDependencyChange);
        return text;
      } catch (error) {
        // A notification/marker write after the durable result must never
        // turn a known paid result back into an unknown request.
        if (resultCommitted) throw Object.assign(error, { category: 'storage', code: error.code || 'SOURCE_DEPENDENCY_SYNC' });
        const requestState = unknownResult(error) || error.name === 'AbortError' || !error.category && !error.httpStatus ? 'unknown' : 'failed';
        if (error.category !== 'storage') {
          await atomic(file, { ...state, requestState });
          await atomic(marker, { ...state, requestState, sourceTextKey: key });
          await notifyDependencies(profile, key, { ...state, requestState }, onDependencyChange);
          if (requestState === 'unknown') { Object.assign(error, { requestId, category: 'unknown_submit', ownerRunId: runId, ownerProjectId: state.projectId, consumerRunId: trace.runId, sourceTextKey: key, recoveryOwnerOnly: true }); }
        }
        throw error;
      }
    })();
    activeSources.set(activeKey, work);
    try { return await work; } finally { if (activeSources.get(activeKey) === work) activeSources.delete(activeKey); }
  };
}
async function retrySourceText(profile, { runId, requestId, key, authorization }) {
  if (!/^[a-f0-9]{64}$/.test(key) || !authorization) throw new Error('资料重试授权无效');
  return withSourceLock(profile, key, async () => {
    const file = sourceFile(profile, key);
    const value = await read(file) || await read(path.join(profile, 'skill-runs', id(runId), 'checkpoints', key + '.json'));
    if (!value || value.runId !== runId || value.requestId !== requestId || !['requesting', 'unknown'].includes(value.requestState)) throw Object.assign(new Error('资料请求已变化，或当前任务不是所属任务；请前往所属任务重新核对'), { code: 'SOURCE_RECOVERY_OWNER_REQUIRED', ownerRunId: value?.runId, ownerProjectId: value?.projectId, sourceTextKey: key });
    if (activeSources.has(path.resolve(profile) + ':' + key)) throw Object.assign(new Error('所属资料请求仍在执行，请等待其回执；未授权重复请求'), { code: 'SOURCE_REQUEST_ACTIVE' });
    const receiptRoot = path.join(profile, 'skill-runs', id(runId), 'text-results');
    const receipt = await read(path.join(receiptRoot, id(requestId) + '.json'));
    const part = !receipt && await read(path.join(receiptRoot, id(requestId) + '-part.json'));
    if (receipt?.complete && receipt.requestId === requestId && typeof receipt.text === 'string' && receipt.text.trim() || part?.requestId === requestId && part.outputTruncated === false && typeof part.text === 'string' && part.text.trim()) {
      throw Object.assign(new Error('原资料请求回执已到达，请继续原进度读取回执；未授权追加模型请求'), { code: 'SOURCE_RECEIPT_AVAILABLE', category: 'validation', ownerRunId: runId, ownerProjectId: value.projectId, requestId, sourceTextKey: key });
    }
    const next = { ...value, requestState: 'retry_authorized', retryAuthorization: authorization };
    await atomic(file, next);
    await atomic(path.join(profile, 'skill-runs', id(runId), 'checkpoints', key + '.json'), { ...next, sourceTextKey: key });
    await notifyDependencies(profile, key, next);
    return { ownerRunId: runId, ownerProjectId: value.projectId, requestId, sourceTextKey: key, state: 'retry_authorized' };
  });
}
module.exports = { createSourceText, retrySourceText, listSourceDependencies, recoverDeadSourceLock };
