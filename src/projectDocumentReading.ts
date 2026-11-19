import { verifiedVisualReading, visualReadingLabel } from './projectVisualReading';
import type { DocumentAsset, Project } from './types';
import { projectMaterialDocuments } from './projectMaterials';
const groups = ['documents','brandDocuments','brandLogoDocuments','brandFontDocuments','researchDocuments'] as const;
export function readableDocument(doc: DocumentAsset) { return doc.status === 'parsed' && !!doc.content?.trim() && (!doc.reading || doc.reading.state === 'text-extracted'); }
export function documentReadingLabel(doc: DocumentAsset, projectId?: string) {
  if(projectId && ['ready','partial'].includes(verifiedVisualReading(projectId,doc)?.status || ''))return (readableDocument(doc)?'文字已解析 · ':'')+visualReadingLabel(projectId,doc);
  if (readableDocument(doc)) return '文字已解析 · 图片理解未确认';
  return doc.reading?.state === 'failed' ? '解析失败 · 可补读' : doc.reading?.state === 'needs-vision' ? '需要视觉理解 · 未读懂图片' : doc.reading?.state === 'unsupported' ? '暂不支持解析 · 原件保留' : '原件已保存 · 尚未解析';
}
export function pendingDocumentReading(project: Project) {
  return projectMaterialDocuments(project).filter(doc => !readableDocument(doc));
}
/** Merge only parsing fields into the current record. Never resurrect, duplicate, or overwrite a changed source. */
export function applyDocumentReading(project: Project, scope: string, source: DocumentAsset, result: DocumentAsset): Partial<Project> | null {
  if (project.id !== scope || source.id !== result.id || source.storageKey !== result.storageKey) return null;
  const current = projectMaterialDocuments(project).find(doc => doc.id === source.id);
  if (!current || current.storageKey !== source.storageKey || current.folderSource?.version !== source.folderSource?.version || current.reading?.version !== source.reading?.version || current.content !== source.content) return null;
  const patch: Partial<Project> = {};
  for (const group of groups) if (project[group]) patch[group] = project[group]!.map(doc => doc.id === source.id && doc.storageKey === source.storageKey && doc.folderSource?.version === source.folderSource?.version && doc.reading?.version === source.reading?.version && doc.content === source.content ? { ...doc, content: result.content, status: result.status, reading: result.reading } : doc);
  return patch;
}
