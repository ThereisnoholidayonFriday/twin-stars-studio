import type { DocumentAsset } from './types';
import { saveLocalFile, pendingLocalFiles, acknowledgeLocalUpload, rereadLocalDocument, LOCAL_BATCH_LIMIT, LOCAL_FILE_COUNT_LIMIT, type LibraryFileInput, type PendingLocalFile } from './localLibrary';
export type UploadCommit = (document: DocumentAsset, file: File, phase: 'registered' | 'parsed') => Promise<void | DocumentAsset>;
const active = new Map<string, Promise<void>>();
export async function enqueueLocalDocuments(inputs: (File | LibraryFileInput)[], scope: string, options: { materialRole?: DocumentAsset['materialRole'] } = {}) {
  if (!scope.trim()) throw new Error('缺少资料所属范围');
  const documents: DocumentAsset[] = [], warnings: string[] = [];
  let bytes = 0;
  if (inputs.length > LOCAL_FILE_COUNT_LIMIT) warnings.push('超过本批资料数量上限，其余未保存');
  for (const input of inputs.slice(0, LOCAL_FILE_COUNT_LIMIT)) {
    const { file, relativePath } = 'file' in input ? input : { file: input, relativePath: input.webkitRelativePath };
    try {
      if (!file.size || bytes + file.size > LOCAL_BATCH_LIMIT) throw new Error('文件为空或超过本批资料大小限制');
      const documentId = crypto.randomUUID();
      const stored = await saveLocalFile(file, { relativePath, pendingUpload: { scope, documentId, token: crypto.randomUUID(), materialRole: options.materialRole } });
      bytes += file.size;
      documents.push({ id: documentId, materialRole: options.materialRole, name: stored.name, type: stored.type, size: stored.size, storageKey: stored.storageKey, relativePath: stored.relativePath, status: 'attached' });
    } catch (error) { warnings.push(`${file.name}：${(error as Error).message}`); }
  }
  return { documents, warnings };
}
export async function recoverLocalDocuments(scope: string, commit: UploadCommit, dependencies: {
  list?: (scope: string) => Promise<PendingLocalFile[]>;
  parse?: typeof rereadLocalDocument;
  acknowledge?: typeof acknowledgeLocalUpload;
} = {}) {
  if (!scope.trim()) throw new Error('缺少资料所属范围');
  const previous = active.get(scope) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const tail = previous.then(() => gate, () => gate);
  active.set(scope, tail);
  // Each caller scans once, after the prior caller completes. Late enqueues are not lost.
  await previous.catch(() => {});
  let completed = 0;
  const warnings: string[] = [];
  try {
    for (const stored of await (dependencies.list || pendingLocalFiles)(scope)) {
      // Defense in depth: even a stale/misbehaving list must not cross project scope.
      if (stored.pendingUpload.scope !== scope) continue;
      const document: DocumentAsset = { id: stored.pendingUpload.documentId, materialRole: stored.pendingUpload.materialRole, name: stored.name, type: stored.type, size: stored.size, storageKey: stored.storageKey, relativePath: stored.relativePath, status: 'attached' };
      try {
        const file = new File([stored.blob], stored.name, { type: stored.type });
        const registered = await commit(document, file, 'registered');
        if (registered && (registered.id !== document.id || registered.storageKey !== document.storageKey)) throw new Error('登记后的资料来源已变化，保留恢复记录且不覆盖新版本');
        const current = registered || document;
        // A prior final commit can be durable even when journal acknowledgement failed.
        // Reuse that exact source rather than reparsing and potentially downgrading it.
        const alreadyParsed = current.status === 'parsed' && !!current.content?.trim() && (!current.reading || current.reading.state === 'text-extracted');
        const parsed = alreadyParsed ? current : await (dependencies.parse || rereadLocalDocument)(current);
        await commit(parsed, file, 'parsed');
        await (dependencies.acknowledge || acknowledgeLocalUpload)(stored.storageKey, scope, stored.pendingUpload.token);
        completed++;
        warnings.push(...(parsed.reading?.warnings || []).map(value => `${stored.name}：${value}`));
      } catch (error) { warnings.push(`${stored.name}：${(error as Error).message}；原件和恢复记录仍保留`); }
    }
    return { completed, warnings, busy: false };
  } finally { release(); if (active.get(scope) === tail) active.delete(scope); }
}

export async function listPendingLocalDocuments(scope: string): Promise<DocumentAsset[]> {
  if (!scope.trim()) throw new Error('缺少资料所属范围');
  return (await pendingLocalFiles(scope)).map(stored => ({ id: stored.pendingUpload.documentId, materialRole: stored.pendingUpload.materialRole, name: stored.name, type: stored.type, size: stored.size, storageKey: stored.storageKey, relativePath: stored.relativePath, status: 'attached' }));
}
