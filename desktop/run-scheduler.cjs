// Process-local execution slots. studio-job.json is the durable queue; Electron
// owns the profile's single-instance lock. This is not a distributed worker pool.
function createRunScheduler({ concurrency = 2 } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) throw new Error('Invalid run concurrency');
  const jobs = new Map(), queue = [];
  let activeCount = 0;
  function pump() {
    while (activeCount < concurrency && queue.length) {
      const entry = queue.shift();
      if (!jobs.has(entry.id)) continue;
      entry.active = true; activeCount++;
      Promise.resolve().then(entry.work).then(entry.resolve, entry.reject).finally(() => {
        activeCount--; jobs.delete(entry.id); pump();
      });
    }
  }
  function enqueue(id, work) {
    if (jobs.has(id)) return jobs.get(id).promise;
    const entry = { id, work, active: false };
    entry.promise = new Promise((resolve, reject) => { entry.resolve = resolve; entry.reject = reject; });
    jobs.set(id, entry); queue.push(entry); pump();
    return entry.promise;
  }
  function cancelQueued(id) {
    const entry = jobs.get(id);
    if (!entry || entry.active) return false;
    jobs.delete(id); queue.splice(queue.indexOf(entry), 1); entry.resolve(); return true;
  }
  return { enqueue, cancelQueued, active: id => !!jobs.get(id)?.active, position: id => queue.findIndex(entry => entry.id === id) + 1, concurrency };
}
module.exports = { createRunScheduler };
