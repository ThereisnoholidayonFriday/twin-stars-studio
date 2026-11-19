import type { DocumentAsset } from "./types";
import { readDocumentContent, supportedDocument } from './documentReading';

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
export const LOCAL_FILE_LIMIT = 50 * 1024 * 1024;
export const localFileLimit = (name: string) => /\.(xlsx|pptx|docx)$/i.test(name) ? 256 * 1024 * 1024 : LOCAL_FILE_LIMIT;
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
  options: { relativePath?: string } = {},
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
  await put("files", metadata.storageKey, { ...metadata, blob: file });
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
      const content = readable ? await file.text() : undefined;
      const document: DocumentAsset = {
        id: key(),
        name: stored.name,
        type: stored.type,
        size: stored.size,
        storageKey: stored.storageKey,
        relativePath: stored.relativePath,
        content,
        status: readable ? "parsed" : "attached",
      };
      const result = supportedDocument.test(file.name) ? await readDocumentContent(document, file) : document;
      documents.push(result);
      if (result.reading?.error) warnings.push(`${file.name}：${result.reading.error}`);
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
