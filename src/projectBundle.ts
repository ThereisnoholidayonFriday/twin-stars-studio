import { zip, unzip, strToU8, strFromU8 } from 'fflate';
import type { Project } from './types';
import { createProjectExport, validateImportedProject, downloadFile } from './utils';
import { readLocalFile, saveLocalFile, removeLocalFile } from './localLibrary';
import { brandDocumentVersions, remapBrandSummary } from './brandProvenance';

const groups = ['documents', 'brandDocuments', 'brandFontDocuments', 'brandLogoDocuments', 'researchDocuments'] as const;
const LIMIT = 512 * 1024 * 1024;
export const PROJECT_BUNDLE_ENTRY_LIMIT = 2000;
export const PROJECT_BUNDLE_ORIGINAL_LIMIT = PROJECT_BUNDLE_ENTRY_LIMIT - 2;
type Entry = { group: typeof groups[number]; index: number; path: string; sha256: string; size: number };
const digest = async (bytes: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
/** A portable project plus originals. Service credentials and live job permissions never travel. */
export async function createProjectBundle(project: Project) {
  const files: Record<string, Uint8Array> = {};
  const entries: Entry[] = [], missing: string[] = [];
  const record = createProjectExport(project);
  files['project.json'] = strToU8(JSON.stringify(record));
  let total = files['project.json'].length;
  for (const group of groups) for (const [index, doc] of (project[group] || []).entries()) {
    if (doc.status === 'demo') continue;
    const blob = doc.storageKey ? await readLocalFile(doc.storageKey) : null;
    if (!blob) { missing.push(`${group}: ${doc.name}`); continue; }
    if (entries.length >= PROJECT_BUNDLE_ORIGINAL_LIMIT) throw Error(`项目资料包最多包含 ${PROJECT_BUNDLE_ORIGINAL_LIMIT} 份原文件，请拆分项目后导出。未生成无法恢复的文件。`);
    total += blob.size;
    if (total > LIMIT) throw Error('项目资料包超过 512 MB，请拆分项目后导出。未生成不完整文件。');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const path = `originals/${entries.length}.bin`;
    files[path] = bytes;
    entries.push({ group, index, path, sha256: await digest(bytes), size: bytes.length });
  }
  files['bundle.json'] = strToU8(JSON.stringify({ format: 'twin-stars-bundle', version: 1, entries, missing,
    brandDocumentVersions: brandDocumentVersions(project.brandDocuments || []),
    scope: '项目记录、图片及可读取的文档原文件；不含 API 密钥、目录授权和后台执行检查点。导入后任务暂停。' }));
  total += files['bundle.json'].length;
  if (total > LIMIT) throw Error('项目资料包超过 512 MB，请拆分项目后导出。');
  const bytes = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => zip(files, { level: 1 }, (error, data) => error ? reject(error) : resolve(data as Uint8Array<ArrayBuffer>)));
  if (bytes.length > LIMIT) throw Error('压缩后的项目资料包超过 512 MB，请拆分项目后导出。');
  return { bytes, missing, originals: entries.length };
}
export async function exportProjectBundle(project: Project) {
  const result = await createProjectBundle(project);
  downloadFile(`${project.name}.twinstars.zip`, new Blob([result.bytes], { type: 'application/zip' }));
  return result;
}
export async function importProjectBundle(file: File): Promise<{ project: Project; missing: string[] }> {
  if (file.size > LIMIT) throw Error('项目资料包请小于 512 MB。');
  let expanded = 0, count = 0;
  const input = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array<ArrayBuffer>>>((resolve, reject) => unzip(input, { filter(entry) {
    expanded += entry.originalSize; count++;
    if (expanded > LIMIT || count > PROJECT_BUNDLE_ENTRY_LIMIT || !/^(project\.json|bundle\.json|originals\/\d+\.bin)$/.test(entry.name)) {
      reject(Error('资料包条目、路径或解压大小无效。')); return false;
    }
    return true;
  } }, (error, data) => error ? reject(error) : resolve(data as Record<string, Uint8Array<ArrayBuffer>>)));
  if (!files['project.json'] || !files['bundle.json']) throw Error('资料包缺少项目或附件清单。');
  const manifest = JSON.parse(strFromU8(files['bundle.json']));
  if (manifest.format !== 'twin-stars-bundle' || manifest.version !== 1 || !Array.isArray(manifest.entries) || !Array.isArray(manifest.missing) || manifest.missing.some((v: unknown) => typeof v !== 'string')) throw Error('不支持的资料包格式。');
  if (manifest.brandDocumentVersions !== undefined && (!manifest.brandDocumentVersions || typeof manifest.brandDocumentVersions !== 'object' || Array.isArray(manifest.brandDocumentVersions) || Object.keys(manifest.brandDocumentVersions).length > 10000 || Object.entries(manifest.brandDocumentVersions).some(([id, version]) => id.length > 200 || typeof version !== 'string' || version.length > 200000))) throw Error('品牌原文件版本清单无效。');
  const source = JSON.parse(strFromU8(files['project.json']));
  const project = validateImportedProject(source);
  const seen = new Set<string>();
  // Verify every entry before writing anything into the local file library.
  for (const entry of manifest.entries as Entry[]) {
    const key = `${entry.group}/${entry.index}`;
    const doc = groups.includes(entry.group) && Number.isInteger(entry.index) && entry.index >= 0 ? project[entry.group]?.[entry.index] : undefined;
    if (!doc || seen.has(key) || !/^originals\/\d+\.bin$/.test(entry.path)) throw Error('附件清单与项目不匹配。');
    seen.add(key);
    const bytes = files[entry.path];
    if (!bytes || bytes.length !== entry.size || await digest(bytes) !== entry.sha256) throw Error(`原文件校验失败：${doc.name}`);
  }
  const saved: string[] = [];
  try {
    for (const entry of manifest.entries as Entry[]) {
      const doc = project[entry.group]![entry.index];
      const stored = await saveLocalFile(new File([files[entry.path]], doc.name, { type: doc.type }), { relativePath: doc.relativePath });
      saved.push(stored.storageKey); doc.storageKey = stored.storageKey;
    }
  } catch (error) { await Promise.allSettled(saved.map(key => removeLocalFile(key))); throw error; }
  if (project.brandSummary && manifest.brandDocumentVersions) {
    // Rebind only a source version that matched the exported current original
    // and whose bundled bytes were verified and successfully restored. A stale
    // rule for an older manual must never point at the newly uploaded manual.
    project.brandSummary = remapBrandSummary(project.brandSummary, source.project.brandDocuments || [], project.brandDocuments || [], manifest.brandDocumentVersions);
  }
  const missing = groups.flatMap(group => (project[group] || []).filter(doc => doc.status !== 'demo' && !doc.storageKey).map(doc => `${group}: ${doc.name}`));
  project.messages = project.messages.slice(0, source.project.messages.length);
  project.messages.push({ id: crypto.randomUUID(), role: 'system', time: new Date().toISOString(), text: `资料包已恢复 ${saved.length} 份原文件。${missing.length ? `以下原文件未在导出时找到：${missing.join('、')}` : '包内原文件校验通过。'} 目录授权和后台执行检查点不随资料包迁移，自动任务保持暂停。` });
  return { project, missing };
}
