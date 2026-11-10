const fs = require('node:fs/promises');
const path = require('node:path');
const { id, atomic } = require('./service-storage.cjs');

// Immutable event files avoid a torn JSONL tail after process termination. A
// sequence is an observation cursor, never business state or approval evidence.
function createRunEvents(root) {
  const pending = new Map(), sequences = new Map();
  const directory = runId => path.join(root(id(runId)), 'studio-events');
  async function files(runId) {
    return (await fs.readdir(directory(runId)).catch(error => { if (error.code === 'ENOENT') return []; throw error; }))
      .filter(name => /^\d{10}\.json$/.test(name)).sort();
  }
  function append(runId, type, detail = {}) {
    id(runId);
    const previous = pending.get(runId) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      if (!sequences.has(runId)) sequences.set(runId, Number((await files(runId)).at(-1)?.slice(0, 10) || 0));
      const sequence = sequences.get(runId) + 1;
      // Whitelist metadata: no model payloads, URLs, credentials or prompts.
      const safe = Object.fromEntries(['status', 'previousStatus', 'attemptId', 'assetId', 'stage', 'reasonCode'].filter(key => detail[key] !== undefined).map(key => [key, String(detail[key]).slice(0, 160)]));
      for (const key of ['summary', 'error', 'source', 'resultRef']) if (typeof detail[key] === 'string') safe[key] = detail[key].slice(0, key === 'summary' ? 12000 : 2000);
      const event = { sequence, type, time: new Date().toISOString(), ...safe };
      await atomic(path.join(directory(runId), String(sequence).padStart(10, '0') + '.json'), event);
      sequences.set(runId, sequence); return event;
    });
    pending.set(runId, task);
    return task.finally(() => { if (pending.get(runId) === task) pending.delete(runId); });
  }
  async function list(runId, after = 0, limit = 100) {
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('无效事件游标');
    const selected = (await files(runId)).filter(name => Number(name.slice(0, 10)) > after).slice(0, limit + 1);
    const events = await Promise.all(selected.slice(0, limit).map(async name => JSON.parse(await fs.readFile(path.join(directory(runId), name), 'utf8'))));
    return { events, cursor: events.at(-1)?.sequence || after, hasMore: selected.length > limit };
  }
  return { append, list };
}
module.exports = { createRunEvents };
