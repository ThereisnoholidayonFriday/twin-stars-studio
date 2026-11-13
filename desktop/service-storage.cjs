const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const id = value => { if (typeof value !== 'string' || !/^[\w.-]{1,160}$/.test(value) || value === '.' || value === '..') throw new Error('无效标识'); return value; };
const within = (root, relative) => { const target = path.resolve(root, relative); const rel = path.relative(root, target); if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('路径超出授权范围'); return target; };
const writes = new Map();
const storageListeners = new Set();
const changed = file => { for (const listener of storageListeners) { try { listener(file); } catch {} } };
function onStorageChange(listener) { storageListeners.add(listener); return () => storageListeners.delete(listener); }
const pendingSuffix = '.pending-write.json';
const storageError = (cause, stage, recoverable = false) => Object.assign(new Error(`任务资料未能保存（${cause.code || 'IO_ERROR'}）。原文件已保留；请核对可写性、磁盘空间或文件占用，再重试保存。`, { cause }), { code: cause.code || 'IO_ERROR', category: 'storage', stage, recoverable });
async function fileHash(file) { try { return hash(await fs.readFile(file)); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
async function pending(file) {
  let record;
  try { record = await read(file + pendingSuffix); } catch (cause) { throw storageError({ code: cause.code || 'RECOVERY_INVALID' }, 'recovery'); }
  if (record && (record.version !== 1 || typeof record.temp !== 'string' || path.basename(record.temp) !== record.temp || !record.temp.startsWith(path.basename(file) + '.') || !record.temp.endsWith('.tmp') || !/^[a-f0-9]{64}$/.test(record.contentHash) || !(record.baseHash === null || /^[a-f0-9]{64}$/.test(record.baseHash)))) throw storageError({ code: 'RECOVERY_INVALID' }, 'recovery');
  return record;
}
async function writeBytes(file, bytes) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  let handle, keep = false, stage = 'prepare';
  try {
    if (await pending(file)) throw storageError({ code: 'SAVE_PENDING' }, 'recovery', true);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const baseHash = await fileHash(file);
    stage = 'write';
    handle = await fs.open(temp, 'wx');
    await handle.writeFile(bytes); await handle.sync();
    await handle.close(); handle = undefined;
    stage = 'commit';
    for (let attempt = 0; ; attempt++) {
      try { await fs.rename(temp, file); break; }
      catch (cause) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(cause.code) || attempt >= 5) {
          // Keep the fsynced result. Recovery compares both versions before
          // replacing anything, and never reruns the operation that produced it.
          keep = true;
          let recoverable = false, journalCreated = false;
          try {
            const journal = await fs.open(file + pendingSuffix, 'wx');
            journalCreated = true;
            try { await journal.writeFile(JSON.stringify({ version: 1, temp: path.basename(temp), baseHash, contentHash: hash(bytes), code: cause.code || 'IO_ERROR', createdAt: new Date().toISOString() })); await journal.sync(); recoverable = true; }
            finally { await journal.close(); }
          } catch {
            // An incomplete journal would block every later storage check.
            // Remove only our own unsynced record; EEXIST belongs to another
            // writer. The fsynced result bytes remain available for inspection.
            if (journalCreated && !recoverable) await fs.rm(file + pendingSuffix, { force: true }).catch(() => {});
          }
          throw storageError(cause, stage, recoverable);
        }
        await new Promise(resolve => setTimeout(resolve, 40 * 2 ** attempt));
      }
    }
  } catch (error) { throw error.category === 'storage' ? error : storageError(error, stage); }
  finally { await handle?.close().catch(() => {}); if (!keep) await fs.rm(temp, { force: true }).catch(() => {}); }
}
function atomicBytes(file, bytes) {
  const target = path.resolve(file), key = process.platform === 'win32' ? target.toLowerCase() : target;
  // Serialize writes to the same checkpoint; an older write must never replace a newer one.
  const next = (writes.get(key) || Promise.resolve()).catch(() => {}).then(() => writeBytes(target, bytes));
  writes.set(key, next);
  const cleanup = () => { changed(target); if (writes.get(key) === next) writes.delete(key); };
  next.then(cleanup, cleanup);
  return next;
}
const atomic = (file, value) => atomicBytes(file, JSON.stringify(value, null, 2));
async function read(file, fallback = null) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } }
async function pendingWrites(root) {
  const rows = [];
  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
      if (entry.isSymbolicLink()) continue;
      const name = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile() && entry.name.endsWith(pendingSuffix)) {
        const file = name.slice(0, -pendingSuffix.length);
        const record = await pending(file);
        if (record) rows.push({ file, ...record });
      }
    }
  }
  await walk(root); return rows;
}
async function retryPending(file) {
  const target = path.resolve(file), key = process.platform === 'win32' ? target.toLowerCase() : target;
  const task = (writes.get(key) || Promise.resolve()).catch(() => {}).then(async () => {
    const record = await pending(target); if (!record) return false;
    const current = await fileHash(target), temp = path.join(path.dirname(target), record.temp);
    if (current !== record.contentHash) {
      if (current !== record.baseHash) throw storageError({ code: 'SAVE_CONFLICT' }, 'recovery', true);
      const actual = await fs.realpath(temp), parent = await fs.realpath(path.dirname(target)); within(parent, path.relative(parent, actual));
      if (await fileHash(actual) !== record.contentHash) throw storageError({ code: 'RECOVERY_HASH_MISMATCH' }, 'recovery');
      try { await fs.rename(actual, target); } catch (cause) { throw storageError(cause, 'commit', true); }
    }
    await fs.rm(temp, { force: true }); await fs.rm(target + pendingSuffix, { force: true }); return true;
  });
  writes.set(key, task); const cleanup = () => { changed(target); if (writes.get(key) === task) writes.delete(key); }; task.then(cleanup, cleanup); return task;
}
module.exports = { hash, id, within, atomic, atomicBytes, read, pending, pendingWrites, retryPending, storageError, onStorageChange };
