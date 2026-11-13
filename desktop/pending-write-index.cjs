const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pending, onStorageChange } = require('./service-storage.cjs');
const suffix = '.pending-write.json';
const canonical = value => { const name = path.resolve(value); return process.platform === 'win32' ? name.toLowerCase() : name; };
const contains = (root, file) => file === root || file.startsWith(root + path.sep);

async function inspectPending(file, inspect = pending) {
  try { const record = await inspect(file); return record ? { ...record, file } : null; }
  catch (error) {
    // Keep invalid journals scoped to their actual consumers. A damaged file
    // elsewhere must not throw before callers can filter their dependencies.
    return { file, invalid: true, code: error.code || 'RECOVERY_INVALID', error: error.message || '待保存记录无法读取' };
  }
}
async function scanPendingFiles(root, inspect = pending) {
  const rows = [];
  async function walk(directory) {
    for (const entry of await fsp.readdir(directory, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile() && file.endsWith(suffix)) {
        const row = await inspectPending(file.slice(0, -suffix.length), inspect);
        if (row) rows.push(row);
      }
    }
  }
  await walk(path.resolve(root)); return rows;
}

// Display reads reuse an inventory and update only changed journals/targets.
// Mutation gates request fresh=true. Local invalidation is synchronous; fs.watch
// covers external workers, with TTL rescans when events are missing/coalesced.
function createPendingWriteIndex({ scan, inspect = pending, maxAge = 30000, watch = fs.watch, now = Date.now } = {}) {
  scan ||= root => scanPendingFiles(root, inspect);
  const entries = new Map(), counters = { scans: 0, incrementalReads: 0, cacheHits: 0, mergedReads: 0, watcherEvents: 0 };
  let closed = false;
  function changed(state, file, structural = false) {
    state.generation++;
    const name = canonical(file);
    if (name === state.key) { state.fullDirty = true; return; }
    const target = file.endsWith(suffix) ? file.slice(0, -suffix.length) : file;
    const previous = state.dirty.get(canonical(target));
    state.dirty.set(canonical(target), { file: path.resolve(target), structural: structural || previous?.structural, generation: state.generation });
  }
  function invalidate(file) {
    const absolute = path.resolve(file), name = canonical(absolute);
    for (const state of entries.values()) if (contains(state.key, name)) changed(state, absolute);
  }
  const unsubscribe = onStorageChange(invalidate);
  function attachWatcher(state) {
    if (state.watcher || closed || !watch) return;
    try {
      state.watcher = watch(state.root, { recursive: true, persistent: false }, (event, filename) => {
        counters.watcherEvents++;
        if (!filename) { state.generation++; state.fullDirty = true; return; }
        const file = path.resolve(state.root, String(filename));
        if (!contains(state.key, canonical(file))) return;
        if (!file.endsWith(suffix) && file.endsWith('.tmp')) return;
        changed(state, file, event === 'rename' && !file.endsWith(suffix));
      });
      state.watcher.on('error', () => { state.watcher?.close(); state.watcher = null; state.generation++; state.fullDirty = true; state.expires = 0; });
    } catch { state.watcher = null; }
  }
  async function refreshFile(state, item) {
    counters.incrementalReads++;
    const row = await inspectPending(item.file, inspect), target = canonical(item.file);
    if (row) state.rows.set(target, row); else state.rows.delete(target);
    if (!item.structural) return;
    let stat;
    try { stat = await fsp.lstat(item.file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!stat || stat.isSymbolicLink() || stat.isDirectory()) {
      // A directory rename/create may coalesce its children's journal events.
      // Reconcile that subtree, never every indexed project/root.
      const descendants = stat?.isDirectory() && !stat.isSymbolicLink() ? await scan(item.file) : [];
      for (const file of state.rows.keys()) if (file.startsWith(target + path.sep)) state.rows.delete(file);
      for (const value of descendants) state.rows.set(canonical(value.file), value);
    }
  }
  async function list(root, { fresh = false } = {}) {
    if (closed) throw new Error('待保存索引已关闭');
    const target = canonical(root);
    let state = entries.get(target);
    if (!state) {
      state = { key: target, root: path.resolve(root), generation: 0, initialized: false, rows: new Map(), result: null, dirty: new Map(), fullDirty: true, active: null, activeFull: false, expires: 0, watcher: null };
      entries.set(target, state); attachWatcher(state);
    }
    if (fresh && !(state.active && state.activeFull)) state.fullDirty = true;
    if (state.active) { counters.mergedReads++; return state.active; }
    if (state.initialized && !state.fullDirty && !state.dirty.size && now() < state.expires) { counters.cacheHits++; return state.result; }
    state.activeFull = !state.initialized || state.fullDirty || now() >= state.expires;
    const work = (async () => {
      let rounds = 0;
      do {
        if (++rounds > 32) throw Object.assign(new Error('待保存记录仍在变化，请稍后重读；未将当前结果视为已保存'), { code: 'STORAGE_INDEX_BUSY', category: 'storage' });
        if (!state.initialized || state.fullDirty || now() >= state.expires) {
          state.fullDirty = false; state.activeFull = true; counters.scans++;
          const generation = state.generation;
          const rows = await scan(state.root);
          state.rows = new Map(rows.map(row => [canonical(row.file), row]));
          state.initialized = true;
          attachWatcher(state);
          state.expires = now() + (state.watcher ? Math.max(1, maxAge) : Math.min(Math.max(1, maxAge), 1000));
          // A scan may have walked a directory before a new journal appeared.
          // Overlay all events that arrived before/during it before returning.
          if (generation !== state.generation) state.result = null;
        }
        const changes = [...state.dirty.values()]; state.dirty.clear();
        for (const item of changes) await refreshFile(state, item);
      } while (state.fullDirty || state.dirty.size);
      state.result = [...state.rows.values()].sort((a, b) => a.file.localeCompare(b.file));
      return state.result;
    })();
    state.active = work;
    try { return await work; }
    catch (error) { state.fullDirty = true; throw error; }
    finally { if (state.active === work) { state.active = null; state.activeFull = false; } }
  }
  return { list, invalidate, stats: () => ({ ...counters, roots: entries.size }), close() { closed = true; unsubscribe(); for (const state of entries.values()) state.watcher?.close(); entries.clear(); } };
}
module.exports = { createPendingWriteIndex, scanPendingFiles };
