import {
  createWorkspaceCodec,
  isWorkspaceRecord,
  workspaceValueIds,
} from "../workspaceCodec";
export async function readLegacy(): Promise<{
  projects: { id: string; name: string }[];
  [key: string]: unknown;
}> {
  const databases = await indexedDB.databases();
  if (!databases.some((d) => d.name === "twin-stars-studio"))
    return { projects: [] };
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("twin-stars-studio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const read = (store: string, key: IDBValidKey) =>
    new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(store, "readonly"),
        req = tx.objectStore(store).get(key);
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  try {
    const raw = await read("workspace", "state");
    if (!isWorkspaceRecord(raw))
      return (raw || { projects: [] }) as {
        projects: { id: string; name: string }[];
      };
    const values = new Map<string, string>();
    for (const id of workspaceValueIds(raw)) {
      const value = await read("workspace-values", id);
      if (typeof value !== "string")
        throw new Error("旧资料引用缺失，停止导入并保留原工作空间");
      values.set(id, value);
    }
    return createWorkspaceCodec().restore(raw, values) as {
      projects: { id: string; name: string }[];
    };
  } finally {
    db.close();
  }
}
