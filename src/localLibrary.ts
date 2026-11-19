import type { DocumentAsset } from "./types";

export type LibraryFileInput = { file: File; relativePath?: string };
export type StoredLocalFile = {
  storageKey: string;
  name: string;
  type: string;
  size: number;
  relativePath?: string;
  createdAt: string;
};
export type LocalDirectoryHandle = {
  kind: "directory";
  name: string;
  values: () => AsyncIterable<
    | LocalDirectoryHandle
    | { kind: "file"; name: string; getFile: () => Promise<File> }
  >;
  queryPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "read" }) => Promise<PermissionState>;
};
import { LOCAL_FILE_LIMIT, localFileLimit } from './documentLimits';
export { LOCAL_FILE_LIMIT, localFileLimit } from './documentLimits';
export const LOCAL_BATCH_LIMIT = 512 * 1024 * 1024;
export const LOCAL_FILE_COUNT_LIMIT = 250;
const key = () => `local-${crypto.randomUUID()}`;
function databaseName() {
  const qa =
    typeof location === "undefined"
      ? null
      : new URLSearchParams(location.search).get("qa");
  return `twin-stars-local-library${qa && /^[a-z0-9-]+$/i.test(qa) ? `-qa-${qa}` : ""}`;
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName(), 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("files");
      request.result.createObjectStore("directories");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("本地资料库无法打开"));
  });
}
async function put(storeName: string, id: string, value: unknown) {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(value, id);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("本地保存失败"));
    };
  });
}
async function get<T>(storeName: string, id: string): Promise<T | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(id);
    let result: T | null = null;
    request.onsuccess = () => {
      result = request.result ?? null;
    };
    transaction.oncomplete = () => {
      database.close();
      resolve(result);
    };
    transaction.onerror = transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("本地文件读取失败"));
    };
  });
}
export function normalizeRelativePath(path: string) {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}
export function isReadableText(name: string, mime = "") {
  return (
    /\.(txt|md|csv|json|ya?ml)$/i.test(name) ||
    /^(text\/(plain|markdown|csv)|application\/json)(;|$)/i.test(mime)
  );
}
export async function saveLocalFile(
  file: File,
  options: { relativePath?: string; pendingUpload?: PendingLocalUpload } = {},
): Promise<StoredLocalFile> {
  if (file.size > localFileLimit(file.name))
    throw new Error(`${file.name} 超过单文件 ${localFileLimit(file.name) / 1024 / 1024} MB 上限`);
  const metadata: StoredLocalFile = {
    storageKey: key(),
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size,
    relativePath:
      normalizeRelativePath(
        options.relativePath || file.webkitRelativePath || "",
      ) || undefined,
    createdAt: new Date().toISOString(),
  };
  await put("files", metadata.storageKey, { ...metadata, blob: file, ...(options.pendingUpload ? { pendingUpload: options.pendingUpload } : {}) });
  return metadata;
}
export async function readLocalFile(storageKey: string): Promise<Blob | null> {
  const record = await get<StoredLocalFile & { blob: Blob }>(
    "files",
    storageKey,
  );
  return record?.blob instanceof Blob ? record.blob : null;
}
export async function removeLocalFile(storageKey: string) {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction('files', 'readwrite');
    tx.objectStore('files').delete(storageKey);
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onerror = tx.onabort = () => { database.close(); reject(tx.error); };
  });
}
export async function downloadLocalFile(storageKey: string, filename: string) {
  const blob = await readLocalFile(storageKey);
  if (!blob)
    throw new Error("此原文件不在当前本机资料库，请从来源文件夹重新导入。");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export async function importLocalDocuments(
  inputs: (File | LibraryFileInput)[],
) {
  const documents: DocumentAsset[] = [];
  const warnings: string[] = [];
  const files: File[] = [];
  let bytes = 0;
  if (inputs.length > LOCAL_FILE_COUNT_LIMIT)
    warnings.push(
      `一次最多保存 ${LOCAL_FILE_COUNT_LIMIT} 份文件，其余未导入。`,
    );
  for (const input of inputs.slice(0, LOCAL_FILE_COUNT_LIMIT)) {
    const { file, relativePath } =
      "file" in input
        ? input
        : { file: input, relativePath: input.webkitRelativePath };
    if (file.size === 0) {
      warnings.push(`${file.name} 未导入：文件为空，无法作为制作资料；如需读取文件夹，请使用“关联文件夹”。`);
      continue;
    }
    if (bytes + file.size > LOCAL_BATCH_LIMIT) {
      warnings.push(`${file.name} 未导入：本次资料超过 ${LOCAL_BATCH_LIMIT / 1024 / 1024} MB。`);
      continue;
    }
    try {
      const stored = await saveLocalFile(file, { relativePath });
      bytes += file.size;
      const readable =
        isReadableText(file.name, file.type) && file.size <= 2 * 1024 * 1024;
      let content = readable ? await file.text() : undefined;
      let reading: DocumentAsset['reading'];
      if (typeof window !== "undefined" && window.studioDesktop?.services) {
        try {
          const sourceData = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
          const result = await window.studioDesktop.services.call('materials.readUpload', { name: file.name, sourceData });
          if (!result.ok) throw new Error(result.error || '解析服务不可用');
          content = result.data.content;
          reading = result.data.reading;
        } catch (error) {
          reading = { version: stored.storageKey, state: 'failed', warnings: ['自动解析失败：' + (error as Error).message + '；原件已保留。'] };
        }
      } else if (!readable) {
        reading = { version: stored.storageKey, state: 'unsupported', warnings: ['原件已保存；此格式需要桌面版自动解析，目前未读取内容。'] };
      }
      if (reading) warnings.push(...reading.warnings.map(message => file.name + '：' + message));
      documents.push({
        id: key(),
        name: stored.name,
        type: stored.type,
        size: stored.size,
        storageKey: stored.storageKey,
        relativePath: stored.relativePath,
        content,
        status: content?.trim() ? "parsed" : "attached",
        reading,
      });
      files.push(file);
    } catch (error) {
      warnings.push(
        error instanceof Error ? error.message : `${file.name} 保存失败`,
      );
    }
  }
  return { documents, files, warnings };
}
export async function collectDirectoryFiles(
  directory: LocalDirectoryHandle,
  options: { maxFiles?: number; maxBytes?: number; maxDepth?: number } = {},
) {
  const maxFiles = options.maxFiles ?? LOCAL_FILE_COUNT_LIMIT;
  const maxBytes = options.maxBytes ?? LOCAL_BATCH_LIMIT;
  const maxDepth = options.maxDepth ?? 12;
  const files: LibraryFileInput[] = [];
  const warnings: string[] = [];
  let bytes = 0;
  let limited = false;
  const walk = async (
    current: LocalDirectoryHandle,
    prefix: string,
    depth: number,
  ) => {
    if (depth > maxDepth) {
      warnings.push(`${prefix} 超过目录层数限制，未读取。`);
      return;
    }
    try {
      for await (const entry of current.values()) {
        if (files.length >= maxFiles) {
          limited = true;
          return;
        }
        const path = `${prefix}/${entry.name}`;
        if (entry.kind === "directory") await walk(entry, path, depth + 1);
        else {
          try {
            const file = await entry.getFile();
            if (file.size > localFileLimit(file.name)) {
              warnings.push(`${path} 超过 ${localFileLimit(file.name) / 1024 / 1024} MB，未读取。`);
              continue;
            }
            if (bytes + file.size > maxBytes) {
              warnings.push(`${path} 超过本次总容量，未读取。`);
              continue;
            }
            files.push({ file, relativePath: normalizeRelativePath(path) });
            bytes += file.size;
          } catch {
            warnings.push(`${path} 无法读取，请检查文件权限。`);
          }
        }
      }
    } catch {
      warnings.push(`${prefix} 无法读取，请重新授权该文件夹。`);
    }
  };
  await walk(directory, directory.name, 0);
  if (limited) warnings.push(`最多读取 ${maxFiles} 份文件，其余未读取。`);
  return { files, warnings };
}
export function supportsDirectoryPicker() {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}
export async function pickLocalDirectory(scopeKey: string) {
  const browser = window as Window & {
    showDirectoryPicker?: (options: {
      mode: "read";
    }) => Promise<LocalDirectoryHandle>;
  };
  if (!browser.showDirectoryPicker)
    throw new Error("此浏览器不支持持续目录授权，请使用上传文件夹。");
  const handle = await browser.showDirectoryPicker({ mode: "read" });
  let remembered = true;
  try {
    await put("directories", scopeKey, handle);
  } catch {
    remembered = false;
  }
  return { handle, remembered };
}
export function getSavedDirectory(scopeKey: string) {
  return get<LocalDirectoryHandle>("directories", scopeKey);
}
export async function readSavedDirectory(scopeKey: string) {
  const handle = await getSavedDirectory(scopeKey);
  if (!handle) throw new Error("尚未保存文件夹授权，请先选择对应文件夹。");
  const permission = await handle.queryPermission?.({ mode: "read" });
  if (permission !== "granted") {
    const requested = await handle.requestPermission?.({ mode: "read" });
    if (requested !== "granted")
      throw new Error("文件夹尚未授权，请重新选择对应文件夹。");
  }
  return handle;
}

/** Re-read an existing saved original. Identity and bytes are never replaced. */
export async function rereadLocalDocument(
  document: DocumentAsset,
  dependencies: {
    read?: (key: string) => Promise<Blob | null>;
    parse?: (blob: Blob, name: string) => Promise<{ content: string; reading: NonNullable<DocumentAsset['reading']> }>;
  } = {},
): Promise<DocumentAsset> {
  try {
    if (!document.storageKey) throw new Error('原件没有本机存储记录，请重新选择原文件导入');
    const blob = await (dependencies.read || readLocalFile)(document.storageKey);
    if (!blob) throw new Error('本机原件不存在，请重新选择原文件导入');
    const parse = dependencies.parse || (async (source: Blob, name: string) => {
      if (typeof window === 'undefined' || !window.studioDesktop?.services) {
        if (isReadableText(name, source.type) && !/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|gif|zip)$/i.test(name) && source.size <= 2 * 1024 * 1024) {
          const content = await source.text();
          return { content, reading: { version: document.storageKey!, state: content.trim() ? 'text-extracted' as const : 'needs-vision' as const, warnings: content.trim() ? [] : ['未提取到可用文字，不能视为已读内容。'] } };
        }
        throw new Error('此格式补读需要桌面版解析服务；原件已保留');
      }
      const sourceData = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(source); });
      const result = await window.studioDesktop.services.call('materials.readUpload', { name, sourceData });
      if (!result.ok) throw new Error(result.error || '解析服务不可用');
      return result.data;
    });
    const result = await parse(blob, document.name);
    return { ...document, content: result.reading.state === 'failed' ? document.content : result.content, reading: result.reading, status: result.reading.state === 'text-extracted' && result.content?.trim() ? 'parsed' : 'attached' };
  } catch (error) {
    return { ...document, status: 'attached', reading: { version: document.reading?.version || document.storageKey || 'missing-original', state: 'failed', warnings: [`补读失败：${(error as Error).message}。已有记录和原件未修改。`] } };
  }
}

export type PendingLocalUpload = { scope: string; documentId: string; token: string; materialRole?: DocumentAsset['materialRole'] };
export type PendingLocalFile = StoredLocalFile & { blob: Blob; pendingUpload: PendingLocalUpload };
/** The original and its registration journal share a single IndexedDB record. */
export async function pendingLocalFiles(scope: string): Promise<PendingLocalFile[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const result: PendingLocalFile[] = [];
    const tx = db.transaction('files', 'readonly');
    const cursor = tx.objectStore('files').openCursor();
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      if (entry.value?.pendingUpload?.scope === scope) result.push(entry.value);
      entry.continue();
    };
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('无法读取待恢复资料')); };
  });
}
/** Acknowledge only the exact journal that was durably applied; never delete bytes. */
export async function acknowledgeLocalUpload(storageKey: string, scope: string, token: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let matched = false;
    const tx = db.transaction('files', 'readwrite'), store = tx.objectStore('files');
    const request = store.get(storageKey);
    request.onsuccess = () => {
      const value = request.result;
      if (value?.pendingUpload?.scope === scope && value.pendingUpload.token === token) {
        matched = true;
        delete value.pendingUpload;
        store.put(value, storageKey);
      }
    };
    tx.oncomplete = () => { db.close(); if (matched) resolve(); else reject(new Error('资料恢复记录已变化或移除，未清理其他版本')); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('待恢复记录确认失败，原件仍保留')); };
  });
}
