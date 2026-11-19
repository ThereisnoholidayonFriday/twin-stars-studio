import { strToU8, zip } from 'fflate';
import type { Project } from './types';
import { approvedWorkAsset, productionWorks } from './productionPlan';
import { readExportImage, safeExportSegment } from './assetExports';

export async function buildProductionDelivery(project: Project, reader = readExportImage) {
  const entries: Record<string, Uint8Array> = Object.create(null);
  const used = new Set<string>();
  const manifest: { key: string; title: string; color: string; languages: string[]; assetId?: string; version?: number; paths: string[]; status: 'delivered' | 'missing'; reason?: string }[] = [];
  let bytes = 0;
  for (const work of productionWorks(project)) {
    const asset = approvedWorkAsset(project, work);
    const item: (typeof manifest)[number] = { key: work.key, title: work.requirement.title, color: work.color, languages: work.languages, paths: [], status: 'missing' };
    if (!asset) item.reason = work.blocked.join('；') || '没有对应当前图需的已批准版本';
    else {
      try {
        const file = await reader(asset);
        if (bytes + file.bytes.byteLength * work.languages.length > 512 * 1024 * 1024) throw new Error('交付包超过 512 MB，请分批导出');
        for (const language of work.languages) {
          const base = `${safeExportSegment(language)}/${safeExportSegment(work.color)}/${safeExportSegment(work.requirement.title)}-V${asset.version}`;
          let path = `${base}.${file.extension}`, suffix = 2;
          while (used.has(path.toLowerCase())) path = `${base}-${suffix++}.${file.extension}`;
          used.add(path.toLowerCase()); entries[path] = file.bytes; bytes += file.bytes.byteLength; item.paths.push(path);
        }
        Object.assign(item, { assetId: asset.id, version: asset.version, status: 'delivered' });
      } catch (error) { item.reason = (error as Error).message; }
    }
    manifest.push(item);
  }
  const report = { projectId: project.id, project: project.name, exportedAt: new Date().toISOString(), required: manifest.length, delivered: manifest.filter(item => item.status === 'delivered').length, placements: manifest.reduce((count, item) => count + item.paths.length, 0), items: manifest };
  entries['交付清单.json'] = strToU8(JSON.stringify(report, null, 2));
  entries['交付说明.txt'] = strToU8(`应交 ${report.required} 张独立作品，实交 ${report.delivered} 张，文件位置 ${report.placements} 个，欠交 ${report.required - report.delivered} 张。\n\n${manifest.filter(item => item.status === 'missing').map(item => `${item.title} · ${item.color} · ${item.languages.join('、')}：${item.reason}`).join('\n')}\n\n本包包含图像文件；不含可编辑源文件。`);
  const archive = await new Promise<Uint8Array>((resolve, reject) => zip(entries, { level: 0 }, (error, data) => error ? reject(error) : resolve(data)));
  return { archive, report };
}
