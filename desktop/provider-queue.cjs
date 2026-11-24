const pools = new Map();
// One FIFO per provider account, shared by model configurations and projects.
function providerQueue(key) {
  if (!pools.has(key))
    pools.set(key, { active: false, nextAt: 0, waiting: [] });
  const pool = pools.get(key);
  const pump = () => {
    if (pool.active || !pool.waiting.length) return;
    const delay = pool.nextAt - Date.now();
    if (delay > 0) {
      clearTimeout(pool.timer);
      pool.timer = setTimeout(pump, Math.min(delay, 2147483647));
      return;
    }
    const entry = pool.waiting.shift();
    entry.signal?.removeEventListener("abort", entry.abort);
    pool.active = true;
    let released = false;
    entry.resolve(() => {
      if (released) return;
      released = true;
      pool.active = false;
      pool.nextAt = Math.max(pool.nextAt, Date.now() + 1000);
      pump();
    });
  };
  return {
    wait(signal) {
      signal?.throwIfAborted();
      return new Promise((resolve, reject) => {
        const entry = {
          signal,
          resolve,
          abort: () => {
            pool.waiting = pool.waiting.filter((item) => item !== entry);
            if (!pool.waiting.length) clearTimeout(pool.timer);
            reject(signal.reason);
            pump();
          },
        };
        signal?.addEventListener("abort", entry.abort, { once: true });
        pool.waiting.push(entry);
        pump();
      });
    },
    cooldown(milliseconds) {
      pool.nextAt = Math.max(pool.nextAt, Date.now() + milliseconds);
    },
  };
}
module.exports = { providerQueue };
