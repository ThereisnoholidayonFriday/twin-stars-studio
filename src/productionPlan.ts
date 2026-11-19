import type { Asset, Project, Requirement } from './types';
import { isActiveItem } from './lifecycle';
import { documentVersion } from './requirementDraft';

export type ProductionReview = { id: string; key: string; assetId: string; specification: string; decision: 'approved' | 'rejected' | 'withdrawn'; note: string; createdAt: string };
export type ProductionWork = { key: string; requirement: Requirement; color: string; languages: string[]; copy: string; specification: string; blocked: string[] };
const values = (items: string[] | undefined, fallback: string) => [...new Set(items?.map(value => value.trim()).filter(Boolean) || [])].length ? [...new Set(items!.map(value => value.trim()).filter(Boolean))] : [fallback];

export function productionWorks(project: Project): ProductionWork[] {
  return project.requirements.flatMap(requirement => {
    const languages = values(requirement.languages, requirement.language || project.language);
    const hasCopy = !!requirement.copy.trim() || Object.values(requirement.languageCopy || {}).some(value => value.trim());
    const shared = requirement.textless && requirement.shareAcrossLanguages && !hasCopy;
    const groups = shared ? [languages] : languages.map(language => [language]);
    return values(requirement.colors, '默认').flatMap(color => groups.map(group => {
      const key = JSON.stringify([requirement.id, color, shared ? '*' : group[0]]);
      const localBlock = [...(project.productionBlocks || [])].reverse().find(item => item.key === key)?.reason;
      const copy = requirement.textless ? '' : requirement.languageCopy?.[group[0]] ?? (group[0] === languages[0] ? requirement.copy : '');
      const blocked = [!requirement.confirmed ? '图需待确认' : '', requirement.blockedReason || '', localBlock || '', ...(!requirement.title.trim() || !requirement.description.trim() ? ['图位标题或画面要求缺失'] : [])];
      if (requirement.textless && hasCopy) blocked.push('无字作品与现有文案冲突，请确认是否保留文字');
      if (!requirement.textless && hasCopy && !copy.trim()) blocked.push(`${group[0]} 准确文案待补充`);
      for (const source of requirement.sources || []) {
        const doc = [...project.documents, ...(project.researchDocuments || []), ...(project.brandDocuments || [])].find(document => document.id === source.documentId);
        if (!doc) blocked.push(`资料已移除：${source.location}`);
        else if (documentVersion(doc) !== source.version) blocked.push(`资料已更新：${doc.name}，请复核引用`);
      }
      // Exclude confirmation and delivery folders: adding a language for a textless shared image does not change its pixels.
      const specification = JSON.stringify([requirement.title, requirement.description, copy, requirement.size, requirement.resolution, color, shared ? '*' : group, requirement.sources || []]);
      return { key, requirement, color, languages: group, copy, specification, blocked: blocked.filter(Boolean) };
    }));
  });
}

export function workCandidates(project: Project, work: ProductionWork) {
  const bound = new Set(project.assets.filter(asset => asset.productionBinding?.key === work.key).map(asset => asset.id));
  const reviewed = project.productionReviews?.filter(review => review.key === work.key).map(review => review.assetId) || [];
  reviewed.forEach(id => bound.add(id));
  let changed = true;
  while (changed) { changed = false; for (const asset of project.assets) if (asset.parentId && bound.has(asset.parentId) && !bound.has(asset.id)) { bound.add(asset.id); changed = true; } }
  return project.assets.filter(asset => bound.has(asset.id) && isActiveItem(asset) && asset.origin !== 'demo' && asset.status !== 'source');
}

export function approvedWorkAsset(project: Project, work: ProductionWork) {
  if (work.blocked.length) return undefined;
  const latest = [...(project.productionReviews || [])].reverse().find(review => review.key === work.key && review.decision !== 'rejected');
  if (!latest || latest.decision !== 'approved' || latest.specification !== work.specification) return undefined;
  const asset = project.assets.find(item => item.id === latest.assetId && isActiveItem(item) && item.origin !== 'demo' && item.status !== 'failed' && item.status !== 'source');
  return asset && !workSizeIssue(work, asset) ? asset : undefined;
}

export function workSizeIssue(work: ProductionWork, asset: Asset) {
  const match = work.requirement.size.match(/^\s*(\d+)\s*[x×X]\s*(\d+)\s*$/);
  if (!asset.width || !asset.height) return '图片尺寸尚未读取';
  return match && (asset.width !== Number(match[1]) || asset.height !== Number(match[2])) ? `尺寸不符：需要 ${match[1]} × ${match[2]}，实际 ${asset.width} × ${asset.height}` : '';
}

export function reviewWork(project: Project, key: string, assetId: string, decision: ProductionReview['decision'], note = ''): Partial<Project> {
  const work = productionWorks(project).find(item => item.key === key);
  const asset = project.assets.find(item => item.id === assetId && isActiveItem(item));
  if (!work || !asset || asset.origin === 'demo' || asset.status === 'source' || asset.status === 'failed') throw new Error('请选用实际候选作品，原图与演示图不能标为交付稿。');
  if (decision === 'approved') {
    if (work.blocked.length) throw new Error(work.blocked.join('；'));
    const issue = workSizeIssue(work, asset); if (issue) throw new Error(issue);
  }
  return { productionReviews: [...(project.productionReviews || []), { id: crypto.randomUUID(), key, assetId, specification: work.specification, decision, note, createdAt: new Date().toISOString() }] };
}

export function productionSummary(project: Project) {
  const works = productionWorks(project);
  return { works, independent: works.length, placements: works.reduce((count, work) => count + work.languages.length, 0),
    approved: works.filter(work => approvedWorkAsset(project, work)).length,
    blocked: works.filter(work => work.blocked.length).length,
    estimatedCalls: works.filter(work => !work.blocked.length && !approvedWorkAsset(project, work) && !workCandidates(project, work).some(asset => asset.productionBinding?.specification === work.specification)).length,
  };
}

export function productionPrompt(work: ProductionWork) {
  return `${work.requirement.title}\n${work.requirement.description}\n颜色：${work.color}\n尺寸：${work.requirement.size}\n${work.requirement.textless ? '无图内文字' : `语言：${work.languages.join('、')}\n准确文案：${work.copy || '尚未提供，请勿编造'}`}`;
}

/** A dispatch snapshot derived from the editable plan, not a second source of task state. */
export function productionScope(project: Project) {
  const summary = productionSummary(project);
  return { independent: summary.independent, placements: summary.placements, estimatedFirstCalls: summary.estimatedCalls,
    works: summary.works.map(work => ({ key: work.key, requirementId: work.requirement.id, title: work.requirement.title, color: work.color, languages: work.languages, sharedTextless: !!work.requirement.textless && !!work.requirement.shareAcrossLanguages && !work.requirement.copy.trim(), size: work.requirement.size, confirmed: work.requirement.confirmed, blocked: work.blocked })),
  };
}

/** Resolving a scoped gap preserves its history and does not change other colors or languages. */
export function blockProductionWork(project: Project, key: string, reason: string): Partial<Project> {
  if (!productionWorks(project).some(work => work.key === key)) throw new Error('图位已变更，请重新选择。');
  return { productionBlocks: [...(project.productionBlocks || []), { id: crypto.randomUUID(), key, reason: reason.trim(), createdAt: new Date().toISOString() }] };
}

export function inheritProductionBinding(project: Project, referenceIds: string[], explicit?: Asset['productionBinding']) {
  if (explicit) return explicit;
  const bindings = project.assets.filter(asset => referenceIds.includes(asset.id) && asset.productionBinding).map(asset => asset.productionBinding!);
  return bindings.length && bindings.every(binding => binding.key === bindings[0].key && binding.specification === bindings[0].specification) ? bindings[0] : undefined;
}
