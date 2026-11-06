const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, read, hash, id } = require('./service-storage.cjs');

// Called inside the controller's single-writer queue. State remains authoritative;
// the journal prevents replay of a caller-supplied operation ID after lost IPC.
function createControlJournal(root) {
  async function execute(runId, { operationId = crypto.randomUUID(), action, payload, params, revision }, command) {
    const file = path.join(root(runId), 'studio-operations', id(operationId) + '.json');
    const fingerprint = hash({ action, payload, params });
    const previous = await read(file);
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new Error('同一操作编号对应不同的控制命令');
      if (previous.status === 'complete') return previous.result;
      // A killed child may have committed its state. Never infer failure merely
      // from a missing response; the runner reconciles the canonical state first.
      throw new Error('此前控制操作尚未确认完成，请核对当前控制状态后恢复；不会重复执行');
    }
    const entry = { schemaVersion: 1, operationId, action, fingerprint, beforeRevision: revision, status: 'pending', startedAt: new Date().toISOString() };
    await atomic(file, entry);
    const result = await command();
    await atomic(file, { ...entry, status: 'complete', completedAt: new Date().toISOString(), result });
    return result;
  }
  return { execute };
}
module.exports = { createControlJournal };
