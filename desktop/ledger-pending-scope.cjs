const fs = require('node:fs/promises');
const path = require('node:path');
const { read, id, storageError } = require('./service-storage.cjs');

// Read only this run's durable request identities. In particular, a consumer's
// shared-source failure belongs to the owner and cannot authorize its recovery.
async function ownRequestIds(profile, job) {
  const root = path.join(profile, 'skill-runs', id(job.id)), ids = new Set();
  const add = value => { if (typeof value === 'string' && /^[\w.-]{1,160}$/.test(value) && !['.', '..'].includes(value)) ids.add(value); };
  const inspect = record => {
    if (!record || record.ownerRunId && record.ownerRunId !== job.id || record.runId && record.runId !== job.id) return;
    add(record.callId); add(record.requestId);
  };
  inspect(job.failure); inspect(job.inFlight); inspect(job.dispatchIntent);
  for (const value of [...Object.values(job.inFlights || {}), ...Object.values(job.dispatchIntents || {})]) inspect(value);
  try {
    const budget = await read(path.join(root, 'analysis-budget.json'));
    for (const requestId of Object.keys(budget?.requests || {})) add(requestId);
    for (const directory of ['checkpoints', 'dispatch', 'provider', 'text-results']) {
      const entries = await fs.readdir(path.join(root, directory), { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || directory === 'checkpoints' && !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
        inspect(await read(path.join(root, directory, entry.name)));
      }
    }
  } catch (error) { throw storageError(error, 'request-identity'); }
  return ids;
}

// Pending journals from other runs are not a global failure. Read errors remain
// scoped rows when a committed record or this run's durable IDs prove ownership.
async function pendingLedgerForRun(profile, job, rows) {
  if (!rows.length) return [];
  const directory = path.resolve(profile, 'call-ledger'), owned = [], unresolved = [];
  const owner = (record, callId) => record?.callId === callId && typeof record.runId === 'string' ? record.runId : null;
  for (const row of rows) {
    const file = path.resolve(row.file);
    if (path.dirname(file) !== directory || !/^[\w.-]+\.json$/.test(path.basename(file))) continue;
    const callId = path.basename(file, '.json');
    const committed = await read(file).catch(() => null), committedOwner = owner(committed, callId);
    if (committedOwner === job.id) { owned.push(row); continue; }
    if (committedOwner) continue;
    let proposed = null;
    if (!row.invalid && typeof row.temp === 'string' && path.basename(row.temp) === row.temp && row.temp.startsWith(path.basename(file) + '.') && row.temp.endsWith('.tmp')) {
      proposed = await read(path.join(directory, row.temp)).catch(() => null);
    }
    const proposedOwner = owner(proposed, callId);
    if (proposedOwner === job.id) owned.push(row);
    else if (!proposedOwner) unresolved.push({ row, callId });
  }
  if (unresolved.length) {
    const ids = await ownRequestIds(profile, job);
    for (const { row, callId } of unresolved) if (ids.has(callId)) owned.push(row);
  }
  return owned;
}
module.exports = { pendingLedgerForRun, ownRequestIds };
