import type { StudioState } from "./types";
import { createLatestWriter } from "./latestWriter";
// Keep browser QA isolated from the designer's live preview workspace.
const qaId =
  typeof location !== "undefined"
    ? new URLSearchParams(location.search).get("qa")
    : null;
const DB =
  qaId && /^[a-z0-9-]+$/i.test(qaId)
    ? qaId === "1"
      ? "twin-stars-studio-qa"
      : `twin-stars-studio-qa-${qaId}`
    : "twin-stars-studio";
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("workspace");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function loadWorkspace(): Promise<StudioState | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("workspace", "readonly");
    const req = tx.objectStore("workspace").get("state");
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}
export const saveWorkspace = createLatestWriter(async (state: StudioState) => {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put(state, "state");
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error("本地保存事务已中止"));
    };
  });
});
export async function backupWorkspaceForRecovery() {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("workspace", "readwrite");
    const store = tx.objectStore("workspace");
    const req = store.get("state");
    req.onsuccess = () => {
      if (req.result)
        store.put(
          { createdAt: new Date().toISOString(), state: req.result },
          "recovery-backup",
        );
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function backupWorkspaceBeforeUpdate() {
  // The app flushes its latest state through the event before creating a recovery point.
  await new Promise<void>((resolve, reject) => {
    window.dispatchEvent(
      new CustomEvent("studio:flush-workspace", {
        detail: { resolve, reject },
      }),
    );
  });
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("workspace", "readwrite"),
      store = tx.objectStore("workspace");
    const request = store.get("state");
    request.onsuccess = () => {
      if (request.result)
        store.put(
          { createdAt: new Date().toISOString(), state: request.result },
          "update-backup",
        );
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
