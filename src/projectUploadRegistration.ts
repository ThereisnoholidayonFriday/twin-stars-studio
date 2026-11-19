import type { DocumentAsset, Project } from './types';
import { projectMaterialDocuments } from './projectMaterials';
import { applyDocumentReading } from './projectDocumentReading';
export function registerProjectUpload(project: Project, scope: string, document: DocumentAsset, allowCreate: boolean): Partial<Project> {
  if (project.id !== scope) throw new Error('项目已切换，原件恢复记录保留。');
  const current = projectMaterialDocuments(project).find(item => item.id === document.id);
  if (current) {
    if (current.storageKey !== document.storageKey) throw new Error('同编号资料的原件已变更，未覆盖当前资料。');
    return {};
  }
  if (!allowCreate) throw new Error('原件尚未登记或资料曾被移除，请在未完成上传列表中明确恢复。');
  return {documents:[...project.documents,document]};
}
export function finishProjectUpload(project: Project, scope: string, source: DocumentAsset, parsed: DocumentAsset): Partial<Project> {
  const patch = applyDocumentReading(project,scope,source,parsed);
  if (!patch) throw new Error('解析期间资料已更新或移除，旧上传结果未覆盖当前记录。');
  return patch;
}
export const uploadedImageId = (documentId: string) => documentId + ':original-image';
