import type { ModelConfig, Project } from './types';
/** In-session scope guard only. Backend re-reads files and verifies previewVersion. */
export function sourceRefreshScope(project: Project, models: ModelConfig[]) {
  const content: (string | undefined)[] = [];
  const assets = project.assets.filter(asset => ['import', 'canvas'].includes(asset.origin)).map(asset => {
    content.push(asset.url);
    return { id: asset.id, name: asset.name, width: asset.width, height: asset.height, role: asset.materialRole, folderSource: asset.folderSource, archivedAt: asset.archivedAt, deletedAt: asset.deletedAt, generatedByModelId: asset.generatedByModelId };
  });
  const documents = [project.documents, project.brandDocuments, project.brandFontDocuments, project.brandLogoDocuments, project.researchDocuments].map(items => items?.map(item => { content.push(item.content); return { ...item, content: undefined }; }));
  const metadata = JSON.stringify({
    projectId: project.id, skillRunId: project.skillRunId,
    folders: project.linkedFolders, folder: project.linkedFolder,
    assets, documents,
    settings: { grade: project.grade, platform: project.platform, language: project.language, brand: project.brand, brandProfileId: project.brandProfileId, brandProfileVersion: project.brandProfileVersion, brandGuidance: project.brandGuidance, brandRules: project.brandRules, requirements: project.requirements, competitorLinks: project.competitorLinks, referenceLinks: project.referenceLinks, researchAssetIds: project.researchAssetIds, coordinator: project.coordinator, sampleMode: project.sampleMode, mobile: project.mobile, sourceExport: project.sourceExport }, models,
  });
  // Keep existing string references; do not stringify 92 full image data URLs on every poll.
  return { metadata, content };
}
export function sameSourceRefreshScope(a: ReturnType<typeof sourceRefreshScope>, b: ReturnType<typeof sourceRefreshScope>) { return a.metadata === b.metadata && a.content.length === b.content.length && a.content.every((value, index) => value === b.content[index]); }
