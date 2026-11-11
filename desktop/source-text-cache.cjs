const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, read, hash, id } = require('./service-storage.cjs');
const { unknownResult } = require('./run-failure.cjs');
const { SOURCE_PROTOCOL, parseSourceBatch } = require('./source-observer.cjs');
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

function createSourceText(profile, models) {
  const active = new Map();
  return async function sourceText(model, prompt, images = [], signal, progress, trace = {}) {
    const key = hash([SOURCE_PROTOCOL, model.id, model.baseUrl, model.modelId, model.protocol, model.chatPath || '', prompt, images.map(hash)]);
    // Calls from chat and the worker share the same committed pure-fact result.
    if (active.has(key)) { await waitForSource(active.get(key), signal); signal?.throwIfAborted?.(); }
    const work = (async () => {
      signal?.throwIfAborted?.();
      const file = path.join(profile, 'material-cache-v2', 'text', key + '.json');
      let saved = await read(file, {});
      if (!saved.requestId && trace.runId) {
        const local = await read(path.join(profile, 'skill-runs', id(trace.runId), 'checkpoints', key + '.json'));
        if (local?.sourceTextKey === key && local.requestId) {
          // The run-local receipt survives profile copies that omit derived
          // caches. Missing shared cache never authorizes replay of an unknown.
          saved = local; await atomic(file, saved);
        }
      }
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
          await atomic(file, { ...saved, text: receipt.text, digest: hash(receipt.text), complete: true, requestState: 'completed' });
          await finishMarker(receipt.text);
          return receipt.text;
        }
        throw Object.assign(new Error(`原资料文字请求结果待核对（任务 ${saved.runId}），已保留断点，未自动重发`), { category: 'unknown_submit', code: 'TEXT_RESULT_UNKNOWN', requestId: saved.requestId });
      }
      const requestId = crypto.randomUUID(), runId = trace.runId || 'source-' + key.slice(0, 32);
      const marker = path.join(profile, 'skill-runs', id(runId), 'checkpoints', key + '.json');
      const state = { ...saved, requestId, runId, requestState: 'requesting', updatedAt: new Date().toISOString() };
      await atomic(marker, { ...state, sourceTextKey: key });
      await atomic(file, state);
      try {
        const text = await models.text(model, prompt, images, signal, '', async event => {
          if (event.partialText) { state.partialText = event.partialText; state.parts = event.parts; await atomic(file, state); await atomic(marker, { ...state, sourceTextKey: key }); }
          await progress?.(event);
        }, saved, { ...trace, runId, callId: requestId, role: images.length ? 'vision' : 'analysis' });
        if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('资料读取没有返回正文'), { category: 'response' });
        if (prompt.startsWith(`资料逐图事实读取 ${SOURCE_PROTOCOL}。`)) parseSourceBatch(text, images.length);
        await atomic(file, { ...state, complete: true, text, digest: hash(text), requestState: 'completed' });
        await atomic(marker, { complete: true, text, digest: hash(text), runId, requestId, requestState: 'completed', sourceTextKey: key });
        return text;
      } catch (error) {
        const requestState = unknownResult(error) || error.name === 'AbortError' || !error.category && !error.httpStatus ? 'unknown' : 'failed';
        if (error.category !== 'storage') {
          await atomic(file, { ...state, requestState });
          await atomic(marker, { ...state, requestState, sourceTextKey: key });
          if (requestState === 'unknown') { error.requestId = requestId; error.category = 'unknown_submit'; }
        }
        throw error;
      }
    })();
    active.set(key, work);
    try { return await work; } finally { if (active.get(key) === work) active.delete(key); }
  };
}
async function retrySourceText(profile, { runId, requestId, key, authorization }) {
  if (!/^[a-f0-9]{64}$/.test(key) || !authorization) throw new Error('资料重试授权无效');
  const file = path.join(profile, 'material-cache-v2', 'text', key + '.json');
  const value = await read(file) || await read(path.join(profile, 'skill-runs', id(runId), 'checkpoints', key + '.json'));
  if (!value || value.runId !== runId || value.requestId !== requestId || !['requesting', 'unknown'].includes(value.requestState)) throw new Error('资料请求已变化，请重新核对');
  await atomic(file, { ...value, requestState: 'retry_authorized', retryAuthorization: authorization });
}
module.exports = { createSourceText, retrySourceText };
