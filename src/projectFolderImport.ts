import type { Asset, DocumentAsset, FolderImportSource, Project } from './types';
import type { LinkedFolder } from './folderAgent';
import { projectFolders } from './projectResources';
import { saveLocalFile } from './localLibrary';
import { studioCall } from './studioServices';
import { documentLocations, type DocumentLocation } from './documentReading';

type MaterialFile = { id: string; relativePath: string; version: string; size: number; status: string; images?: number; warnings?: string[]; reason?: string };
type MaterialManifest = { status: string; files: MaterialFile[]; warnings: string[] };
type Extraction = { file: MaterialFile; sourceData: string; content: string; locations?: DocumentLocation[]; images: { name: string; source: string; imageIndex: number; width: number; height: number }[] };
export type FolderImportReport = { files: number; images: number; unchanged: number; warnings: string[]; failed: number; pending?: number };
const documentKeys = ['documents', 'brandDocuments', 'researchDocuments'] as const;
const activeImports = new Set<string>();
const sameFile = (source: FolderImportSource | undefined, folderId: string, path: string) => source?.folderId === folderId && source.path === path;
const isFolderOriginal = (asset: Asset) => asset.origin === 'import' && !asset.parentId && !asset.layers?.length && !asset.generatedByModelId;
export function folderImportSummary(report: FolderImportReport) {
  return `已保存 ${report.files} 份资料、${report.images} 张图片到项目 · ${report.unchanged} 份未变化${report.warnings.length ? ` · ${report.warnings.length} 个提示` : ''}`;
}
export function importedFolderCounts(project: Project, folderId: string) {
  return {
    documents: documentKeys.flatMap(key => project[key] || []).filter(item => item.folderSource?.folderId === folderId).length,
    images: project.assets.filter(item => !item.deletedAt && !item.archivedAt && item.folderSource?.folderId === folderId).length,
  };
}
export function mergeFolderExtraction(project: Project, folder: LinkedFolder, extraction: Extraction, stored: Pick<DocumentAsset, 'storageKey' | 'type'>, timestamp = new Date().toISOString()): Partial<Project> {
  const { file } = extraction;
  const source: FolderImportSource = { folderId: folder.id, folderName: folder.name, path: file.relativePath, version: file.version, importedAt: timestamp };
  const existing = documentKeys.flatMap(key => project[key] || []).find(item => sameFile(item.folderSource, folder.id, file.relativePath));
  const target = folder.category === '品牌规范' ? 'brandDocuments' : folder.category === '参考素材' ? 'researchDocuments' : 'documents';
  const patch: Partial<Project> = {};
  for (const key of documentKeys) {
    const list = (project[key] || []).filter(item => !sameFile(item.folderSource, folder.id, file.relativePath));
    if (key === target) list.push({ ...(existing?.materialRole ? { materialRole: existing.materialRole } : {}), id: existing?.id || crypto.randomUUID(), name: file.relativePath.split(/[\\/]/).pop()!, relativePath: `${folder.name}/${file.relativePath}`.replace(/\\/g, '/'), size: file.size, ...stored, content: extraction.content, reading: { state: 'ready', version: file.version, warnings: file.warnings || [], locations: documentLocations(extraction.content, extraction.locations) }, status: extraction.content ? 'parsed' : 'attached', folderSource: source });
    if (key === target || list.length !== (project[key] || []).length) patch[key] = list;
  }
  const assets = [...project.assets];
  for (const image of extraction.images) {
    const index = assets.findIndex(item => isFolderOriginal(item) && sameFile(item.folderSource, folder.id, file.relativePath) && item.folderSource?.imageIndex === image.imageIndex);
    const old = assets[index];
    // User edits are separate assets; do not overwrite archived or deleted originals.
    if (old?.deletedAt || old?.archivedAt) continue;
    const value: Asset = { ...old, id: old?.id || crypto.randomUUID(), name: old?.name || `${folder.name}/${image.name}`, url: image.source, width: image.width, height: image.height, version: (old?.version || 0) + (old?.folderSource?.version === file.version ? 0 : 1), status: 'source', origin: 'import', createdAt: old?.createdAt || timestamp, folderSource: { ...source, imageIndex: image.imageIndex } };
    if (index < 0) assets.push(value); else assets[index] = value;
  }
  patch.assets = assets;
  return patch;
}

/** Persist each completed file before starting the next; failures remain retryable. */
export async function importProjectFolders(getProject: () => Project, onChange: (patch: Partial<Project>) => void, onProgress: (message: string) => void = () => {}, folderIds?: string[], options: { cachedOnly?: boolean } = {}) {
  let current = getProject();
  let external = current;
  const refresh = () => { const next = getProject(); if (next !== external) { external = next; current = next; } return current; };
  const projectId = current.id;
  if (activeImports.has(projectId)) throw new Error('此项目正在提取资料，请等待完成');
  activeImports.add(projectId);
  const report: FolderImportReport = { files: 0, images: 0, unchanged: 0, warnings: [], failed: 0 };
  const publish = (patch: Partial<Project>) => { current = { ...refresh(), ...patch }; onChange(patch); };
  try {
    for (const folder of projectFolders(current).filter(item => !folderIds || folderIds.includes(item.id))) {
      try {
        let manifest = options.cachedOnly ? await studioCall<MaterialManifest | null>('materials.status', { projectId, folderId: folder.id }) : null;
        if (!manifest) {
          // Opening an existing library must not rescan a missing/in-progress
          // cache. A never-imported folder still needs its first preparation.
          if (options.cachedOnly && documentKeys.some(key => (refresh()[key] || []).some(item => item.folderSource?.folderId === folder.id))) continue;
          onProgress(`正在扫描并解析 ${folder.name}…`);
          manifest = await studioCall<MaterialManifest>('materials.scanForProject', { projectId, folderId: folder.id });
        }
        if (manifest.status !== 'ready') {
          if (options.cachedOnly) { report.pending = (report.pending || 0) + 1; continue; }
          throw new Error('解析未完成，请继续提取');
        }
        report.warnings.push(...manifest.warnings.map(value => `${folder.name}：${value}`));
        for (const [index, file] of manifest.files.entries()) {
          if (!['parsed', 'partial'].includes(file.status)) {
            report.warnings.push(`${folder.name}/${file.relativePath}：${file.reason || '尚未解析'}`);
            report.failed += file.status === 'unsupported' ? 0 : 1;
            continue;
          }
          report.warnings.push(...(file.warnings || []).map(value => `${folder.name}/${file.relativePath}：${value}`));
          // Read fresh state between files so simultaneous project edits are retained.
          current = refresh();
          if (current.id !== projectId || !projectFolders(current).some(item => item.id === folder.id)) throw new Error('项目或关联目录已变化，停止提取');
          const target = folder.category === '品牌规范' ? 'brandDocuments' : folder.category === '参考素材' ? 'researchDocuments' : 'documents';
          const document = documentKeys.flatMap(key => current[key] || []).find(item => sameFile(item.folderSource, folder.id, file.relativePath));
          const pictures = current.assets.filter(item => isFolderOriginal(item) && sameFile(item.folderSource, folder.id, file.relativePath) && (item.folderSource?.version === file.version || item.deletedAt || item.archivedAt));
          const savedOriginal = document?.folderSource?.version === file.version && document.storageKey ? { storageKey: document.storageKey, type: document.type } : undefined;
          const pictureIndexes = new Set(pictures.map(item => item.folderSource?.imageIndex));
          const allPicturesSaved = Array.from({ length: file.images || 0 }, (_, index) => index).every(index => pictureIndexes.has(index));
          // Compact legacy folder originals when this source is next synchronized.
          // Edited derivatives/history remain untouched; no model calls are involved.
          const hasInlineOriginal = pictures.some(item => !item.deletedAt && !item.archivedAt && item.url.startsWith('data:image/') && item.url.length >= 32 * 1024);
          if (savedOriginal && allPicturesSaved && !hasInlineOriginal) {
            if (!(current[target] || []).some(item => item.id === document!.id)) publish(mergeFolderExtraction(current, folder, { file, sourceData: '', content: document!.content || '', images: [] }, savedOriginal));
            report.unchanged++; continue;
          }
          try {
            onProgress(`载入 ${folder.name}/${file.relativePath} · ${index + 1}/${manifest.files.length}`);
            const extracted = await studioCall<Extraction>('materials.extract', { projectId, folderId: folder.id, fileId: file.id, version: file.version, imageDelivery: 'local', includeSource: !savedOriginal });
            let stored = savedOriginal;
            if (!stored) {
              const binary = atob(extracted.sourceData), bytes = new Uint8Array(binary.length);
              for (let offset = 0; offset < binary.length; offset++) bytes[offset] = binary.charCodeAt(offset);
              const original = new File([bytes], file.relativePath.split(/[\\/]/).pop()!, { type: 'application/octet-stream' });
              stored = await saveLocalFile(original, { relativePath: `${folder.name}/${file.relativePath}` });
            }
            current = refresh();
            if (current.id !== projectId || !projectFolders(current).some(item => item.id === folder.id)) throw new Error('项目或关联目录已变化，未应用此文件');
            publish(mergeFolderExtraction(current, folder, extracted, stored));
            report.files++; report.images += extracted.images.length;
          } catch (error) {
            if ((error as { code?: string }).code === 'MATERIAL_MEMORY_PRESSURE') throw error;
            report.failed++; report.warnings.push(`${folder.name}/${file.relativePath}：${(error as Error).message}`);
          }
        }
      } catch (error) {
        report.failed++; report.warnings.push(`${folder.name}：${(error as Error).message}`);
        if ((error as { code?: string }).code === 'MATERIAL_MEMORY_PRESSURE') break;
      }
    }
    onProgress(folderImportSummary(report));
    return { project: current, report };
  } finally { activeImports.delete(projectId); }
}
