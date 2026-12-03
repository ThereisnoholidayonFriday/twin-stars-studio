const { hash } = require('./service-storage.cjs');
const changed = model => Object.assign(new Error('模型分工已更新'), { code: 'MODEL_SELECTION_CHANGED', model });
async function checkSelection(config, resolve) {
  if (!resolve) return;
  const next = await resolve();
  if (hash(next) !== hash(config)) throw changed(next);
}
// Observe settings only while nothing has been submitted (queue/backoff).
// Never abort a provider request or an accepted image job on a settings change.
async function waitWithSelection(work, config, resolve, signal) {
  if (!resolve) return work(signal);
  const abort = new AbortController();
  const combined = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
  let checking = false, stopped = false;
  const timer = setInterval(async () => {
    if (checking || stopped) return;
    checking = true;
    try { await checkSelection(config, resolve); }
    catch (error) { if (!stopped) abort.abort(error); }
    finally { checking = false; }
  }, 1000);
  try { return await work(combined); }
  finally { stopped = true; clearInterval(timer); }
}
module.exports = { checkSelection, waitWithSelection };
