import type { StudioState } from './types';
import { createLatestWriter } from './latestWriter';
import { createWorkspaceCodec, isWorkspaceRecord, workspaceValueIds } from './workspaceCodec';
import { hydrateWorkspaceValues } from './workspaceHydration';
const qaId = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('qa') : null;
const DB = qaId && /^[a-z0-9-]+$/i.test(qaId)
  ? qaId === '1' ? 'twin-stars-studio-qa' : `twin-stars-studio-qa-${qaId}` : 'twin-stars-studio';
const codec = createWorkspaceCodec();
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(DB, 2);
    request.onupgradeneeded = () => {
      for (const name of ['workspace', 'workspace-values'])
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(new Error('请关闭其他旧版本窗口后重新打开，资料尚未更改。')); };
  });
}
async function readRecord(key: string): Promise<StudioState | null> {
  const db = await database();
  const read = (store: string, id: IDBValidKey) => new Promise<any>((resolve, reject) => {
    const tx = db.transaction(store), request = tx.objectStore(store).get(id);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('本地资料读取失败'));
  });
  try {
    const record = await read('workspace', key);
    const stored = key === 'state' ? record : record?.state;
    if (!isWorkspaceRecord(stored)) return (stored || null) as StudioState | null;
    const persist = window.studioDesktop?.images?.persist;
    if (persist && key === 'state') await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('workspace', 'readwrite'), store = tx.objectStore('workspace');
      const existing = store.get('image-migration-backup');
      existing.onsuccess = () => {
        if (!existing.result) store.put({ createdAt: new Date().toISOString(), state: stored }, 'image-migration-backup');
      };
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('迁移前备份未完成，原项目尚未更改。'));
    });
    const values = await hydrateWorkspaceValues(workspaceValueIds(stored), {
      read: id => read('workspace-values', id),
      ...(persist ? {
        cached: async (id: string) => {
          const cached = await read('workspace', ['image-ref-v1', id]);
          if (typeof cached?.source !== 'string' || !/^twin-stars:\/\/studio\/material-images\/[a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif)$/.test(cached.source)) return;
          try { if ((await fetch(cached.source, { method: 'HEAD' })).ok) return cached.source; } catch { /* Recreate from the untouched original. */ }
        },
        persist: async (source: string) => {
          const result = await persist(source);
          if (!result.source) throw new Error(result.error || '原图尚未保存，已停止恢复；原资料仍然保留。');
          return result.source;
        },
        remember: (id: string, source: string) => new Promise<void>((resolve, reject) => {
          const tx = db.transaction('workspace', 'readwrite');
          tx.objectStore('workspace').put({ source }, ['image-ref-v1', id]);
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(tx.error || new Error('图片恢复记录保存失败，原资料仍然保留。'));
        }),
      } : {}),
    });
    return (key === 'state' ? codec : createWorkspaceCodec()).restore(stored, values) as StudioState;
  } finally { db.close(); }
}
let loading: Promise<StudioState | null> | undefined;
export function loadWorkspace() {
  // StrictMode / repeated mount must share recovery rather than dispatching the
  // same large originals through IPC twice at once.
  return loading ||= readRecord('state').finally(() => { loading = undefined; });
}
export function loadWorkspaceBackup(key: 'recovery-backup' | 'update-backup') { return readRecord(key); }
export const saveWorkspace = createLatestWriter(async (state: StudioState) => {
  const prepared = await codec.prepare(state);
  let db: IDBDatabase | undefined;
  try {
    db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(['workspace', 'workspace-values'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('本地保存事务已中止'));
      try {
        for (const [id, value] of prepared.pending) tx.objectStore('workspace-values').put(value, id);
        // A different window may have reclaimed an old snapshot since this codec
        // cached its IDs. Restore missing values atomically with the new snapshot.
        for (const [id, value] of prepared.values) if (!prepared.pending.has(id)) {
          const store = tx.objectStore('workspace-values'), lookup = store.getKey(id);
          lookup.onsuccess = () => { if (lookup.result === undefined) store.put(value, id); };
        }
        tx.objectStore('workspace').put(prepared.record, 'state');
      } catch (error) { tx.abort(); reject(error); }
    });
    prepared.commit();
  } catch (error) { prepared.abort(); throw error; }
  finally { db?.close(); }
});
async function backupRecord(key: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('workspace', 'readwrite'), store = tx.objectStore('workspace');
    const request = store.get('state');
    request.onsuccess = () => {
      if (request.result) store.put({ createdAt: new Date().toISOString(), state: request.result }, key);
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('备份未能完成')); };
  });
}
// Cleanup considers every stored recovery point, in the same transaction as deletion.
export async function inspectWorkspaceStorage(removeUnused = false) {
  const db = await database();
  return new Promise<{ unusedCount: number; unusedBytes: number; retainedCount: number }>((resolve, reject) => {
    const tx = db.transaction(['workspace', 'workspace-values'], removeUnused ? 'readwrite' : 'readonly');
    const referenced = new Set<string>();
    const report = { unusedCount: 0, unusedBytes: 0, retainedCount: 0 };
    const records = tx.objectStore('workspace').getAll();
    records.onsuccess = () => {
      try {
        for (const value of records.result) {
          const record = isWorkspaceRecord(value) ? value : value?.state;
          if (isWorkspaceRecord(record)) for (const id of workspaceValueIds(record)) referenced.add(id);
        }
        const cursor = tx.objectStore('workspace-values').openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          if (referenced.has(String(entry.key))) report.retainedCount++;
          else {
            report.unusedCount++;
            report.unusedBytes += typeof entry.value === 'string' ? new Blob([entry.value]).size : 0;
            if (removeUnused) entry.delete();
          }
          entry.continue();
        };
      } catch { tx.abort(); }
    };
    tx.oncomplete = () => { db.close(); resolve(report); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('无法确认恢复点引用，已取消清理以保护资料。')); };
  });
}
export function backupWorkspaceForRecovery() { return backupRecord('recovery-backup'); }
export async function backupWorkspaceBeforeUpdate() {
  await new Promise<void>((resolve, reject) => {
    window.dispatchEvent(new CustomEvent('studio:flush-workspace', { detail: { resolve, reject } }));
  });
  await backupRecord('update-backup');
}
