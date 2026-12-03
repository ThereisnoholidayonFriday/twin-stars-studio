// Shared across projects and aliases using the same provider account.
const { hash } = require('./service-storage.cjs');
const buckets = new Map();
function wait(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const done = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, ms);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
function createProviderScheduler({ now = Date.now, sleep = wait, state = buckets } = {}) {
  return async function schedule({ config, token, signal, progress, invoke, checkReady, maxRetries = 2 }) {
    const key = hash([config.baseUrl.replace(/\/+$/, '').toLowerCase(), token || '']);
    let bucket = state.get(key);
    const configuredCapacity = Math.max(1, Math.min(8, config.concurrency || 1));
    if (!bucket) state.set(key, bucket = { active: 0, next: 0, cooldown: 0, limited: false, capacity: configuredCapacity });
    bucket.capacity = Math.min(bucket.capacity, configuredCapacity);
    let retries = 0;
    for (;;) {
      for (;;) {
        signal?.throwIfAborted();
        await checkReady?.();
        const delay = Math.max(bucket.next, bucket.cooldown) - now();
        if (bucket.active < (bucket.limited ? 1 : bucket.capacity) && delay <= 0) break;
        await progress?.({ stage: 'queued', label: delay > 0 ? `服务商冷却中，约 ${Math.ceil(delay / 1000)} 秒后继续` : '等待同一服务商的前序请求' });
        await sleep(Math.max(1, Math.min(delay > 0 ? delay : 100, 1000)), signal);
      }
      bucket.active++;
      bucket.next = now() + 1200;
      let result;
      try { result = await invoke(); }
      finally { bucket.active--; }
      const rateLimited = result && result.ok === false && result.httpStatus === 429 && result.errorCategory === 'rate_limit' && !result.taskId;
      if (!rateLimited) return result;
      bucket.limited = true;
      const requested = Number(result.retryAfterMs);
      const delayMs = Math.max(15000 * 2 ** retries, Number.isFinite(requested) ? requested : 0);
      bucket.cooldown = Math.max(bucket.cooldown, now() + delayMs);
      // Do not silently retry a long quota window or a remotely accepted job.
      if (retries >= maxRetries || delayMs > 120000) return result;
      retries++;
      await progress?.({ stage: 'rate_limited', label: `服务商限流，等待 ${Math.ceil(delayMs / 1000)} 秒后自动继续（${retries}/${maxRetries}）`, retry: retries, delayMs, retryAt: bucket.cooldown });
    }
  };
}
module.exports = { createProviderScheduler };
