import { useEffect, useRef, useState } from 'react';
import { Check, Download, Grid2X2, Pencil, Plus, RotateCcw, Users } from 'lucide-react';
import type { Asset, Project } from '../types';
import { approvedWorkAsset, blockProductionWork, productionSummary, reviewWork, workCandidates, workSizeIssue, type ProductionWork } from '../productionPlan';
import { documentVersion } from '../requirementDraft';
import { projectMaterialDocuments } from '../projectMaterials';
import { buildProductionDelivery } from '../productionDelivery';
import { downloadFile } from '../utils';
import { safeExportSegment } from '../assetExports';
import { saveOriginalImage } from '../imageDownloads';
import { isActiveItem } from '../lifecycle';
import './ProductionBoard.css';

export type ProductionBoardProps = {
  project: Project; onChange: (patch: Partial<Project>) => void; onEdit: (asset: Asset) => void;
  onCanvas: (asset: Asset) => void; onNotify: (text: string) => void;
  onPlan?: () => void; onMake?: (work: ProductionWork) => void; onReviewWithAgent?: (asset: Asset, work: ProductionWork) => void;
};

export default function ProductionBoard({ project, onChange, onEdit, onCanvas, onNotify, onPlan, onMake, onReviewWithAgent }: ProductionBoardProps) {
  const summary = productionSummary(project);
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(project.selectedWorkKey || '');
  const [compareId, setCompareId] = useState('');
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  const [exporting, setExporting] = useState(false);
  const [decoded, setDecoded] = useState<{ id: string; width: number; height: number }>();
  const [imageError, setImageError] = useState('');
  const exportingRef = useRef(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const work = summary.works.find(item => item.key === selected) || summary.works[0];
  const candidateId = project.selectedCandidateByWork?.[work?.key || ''];
  const selectCandidate = (id: string) => onChange({ selectedCandidateByWork: { ...project.selectedCandidateByWork, [work.key]: id } });
  const [gap, setGap] = useState('');
  const candidates = work ? workCandidates(project, work) : [];
  const approved = work && approvedWorkAsset(project, work);
  const candidate = candidates.find(asset => asset.id === candidateId) || approved || candidates.at(-1);
  const comparison = project.assets.find(asset => asset.id === compareId && asset.id !== candidate?.id && isActiveItem(asset));
  useEffect(() => { setCompareId(''); setChecked(false); setNote(''); }, [work?.key]);
  const activeGap = [...(project.productionBlocks || [])].reverse().find(item => item.key === work?.key)?.reason || '';
  useEffect(() => { setGap(activeGap); }, [work?.key, activeGap]);
  useEffect(() => {
    const image = imageRef.current;
    setDecoded(candidate && image?.complete && image.naturalWidth ? { id: candidate.id, width: image.naturalWidth, height: image.naturalHeight } : undefined);
    setImageError(''); setChecked(false);
  }, [candidate?.id, candidate?.url, work?.specification]);
  const sizeIssue = work && candidate && decoded?.id === candidate.id ? workSizeIssue(work, { ...candidate, width: decoded.width, height: decoded.height }) : '请先等待原图载入';
  const decision = (value: 'approved' | 'rejected' | 'withdrawn') => {
    if (!work || !candidate) return;
    try {
      const actual = decoded?.id === candidate.id ? { ...candidate, width: decoded.width, height: decoded.height } : candidate;
      const patch = reviewWork({ ...project, assets: project.assets.map(asset => asset.id === actual.id ? actual : asset) }, work.key, actual.id, value, note);
      onChange({ ...patch, assets: project.assets.map(asset => asset.id === actual.id ? actual : asset) });
      setChecked(false); onNotify(value === 'approved' ? `已采用 V${candidate.version}，其他候选保留。` : value === 'withdrawn' ? '已撤回当前批准，历史记录保留。' : '已记录退回意见，原批准版本保留。');
    } catch (error) { onNotify((error as Error).message); }
  };
  async function exportDelivery() {
    if (exportingRef.current) return;
    exportingRef.current = true; setExporting(true);
    try {
      const result = await buildProductionDelivery(project);
      downloadFile(`${safeExportSegment(project.name)}-交付.zip`, new Blob([new Uint8Array(result.archive).buffer], { type: 'application/zip' }));
      onNotify(`已导出 ${result.report.delivered}/${result.report.required} 张作品；欠项和文件位置已列入清单。`);
    } catch (error) { onNotify((error as Error).message); }
    finally { exportingRef.current = false; setExporting(false); }
  }
  const unassigned = project.assets.filter(asset => isActiveItem(asset) && asset.origin !== 'demo' && !['source', 'failed'].includes(asset.status) && !summary.works.some(item => workCandidates(project, item).some(candidate => candidate.id === asset.id)));
  return <section className="production-board" aria-label="作品与套图">
    <header className="production-heading"><div><h2>作品与套图</h2><p>选定图位，比较候选，再批准交付版本。</p></div><div className="production-actions">
      {onPlan && <button className="button secondary" onClick={onPlan}><Plus size={15}/>整理图需</button>}
      <button className="button primary" disabled={exporting || !summary.works.length} onClick={() => void exportDelivery()}><Download size={15}/>{exporting ? '正在导出…' : `导出已通过 ${summary.approved} 张`}</button>
    </div></header>
    <dl className="production-counts"><div><dt>独立作品</dt><dd>{summary.independent}</dd></div><div><dt>交付位置</dt><dd>{summary.placements}</dd></div><div><dt>已批准</dt><dd>{summary.approved}</dd></div><div><dt>预计首次生图调用</dt><dd>{summary.estimatedCalls}</dd></div></dl>
    <p className="production-hint">调用预估按每个可制作图位一次计算，不含分析、样图与返修；待审候选和演示图不计入交付。</p>
    {!work ? <div className="production-empty"><h3>从图需清单开始</h3><p>导入资料或添加一个图位；单图生成结果会自动归入作品。</p>{onPlan && <button className="button primary" onClick={onPlan}>整理第一份图需</button>}</div> : <>
      <div className="production-filter" role="group" aria-label="筛选图位">{[['all', '全部'], ['pending', '待制作 / 待审'], ['blocked', '有缺口'], ['approved', '已批准']].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
      <div className="production-layout"><div className="production-work-list">{summary.works.filter(item => filter === 'all' || (filter === 'approved' ? !!approvedWorkAsset(project, item) : filter === 'blocked' ? !!item.blocked.length : !item.blocked.length && !approvedWorkAsset(project, item))).map(item => {
        const asset = approvedWorkAsset(project, item); const count = workCandidates(project, item).length;
        return <button className={work.key === item.key ? 'selected' : ''} key={item.key} onClick={() => { setSelected(item.key); onChange({ selectedWorkKey: item.key }); }} aria-pressed={work.key === item.key}>
          <strong>{item.requirement.title}</strong><span>{item.color} · {item.languages.join(' / ')}</span><small>{item.blocked.length ? item.blocked[0] : asset ? `已批准 V${asset.version}` : count ? `${count} 个候选待审` : '待制作'}</small>
        </button>;
      })}</div><article className="production-detail" key={work.key}>
        <header><div><h3>{work.requirement.title}</h3><p>{work.color} · {work.languages.join(' / ')} · {work.requirement.size === 'auto' ? '自动尺寸' : work.requirement.size}</p></div>{onMake && <button className="button primary" disabled={!!work.blocked.length} onClick={() => onMake(work)}>{candidates.length ? '再做一个候选' : '制作此图'}</button>}</header>
        {!!work.blocked.length && <p className="production-blocked" role="status">{work.blocked.join('；')}。其他已通过图位可以先交付。</p>}
        <details className="production-gap"><summary>此颜色与语言的缺口{activeGap ? ' · 待补齐' : ''}</summary><label>仅影响当前图位<input value={gap} onChange={event => setGap(event.target.value)} placeholder="例如：灰色扶手材质参考待补充"/></label><button className="button secondary" disabled={gap.trim() === activeGap} onClick={() => onChange(blockProductionWork(project, work.key, gap))}>保存缺口</button>{activeGap && <button className="button secondary" onClick={() => onChange(blockProductionWork(project, work.key, ''))}>已补齐，解除阻塞</button>}</details>
        {work.blocked.some(reason => reason.startsWith('资料已更新')) && <button className="button secondary" onClick={() => {
          const documents = projectMaterialDocuments(project);
          onChange({ requirements: project.requirements.map(row => row.id === work.requirement.id ? { ...row, confirmed: false, sources: row.sources?.map(source => { const doc = documents.find(item => item.id === source.documentId); return doc ? { ...source, version: documentVersion(doc) } : source; }) } : row) });
          onPlan?.(); onNotify('已采用当前来源版本，请对照原文复核此图需并重新确认；原审批历史保留。');
        }}>复核并采用当前来源</button>}
        <details><summary>图需、准确文案与依据</summary><p>{work.requirement.description}</p><p>文案：{work.requirement.textless ? '无字作品' : work.copy || '尚未提供'}</p>{work.requirement.sources?.map((source, index) => <p key={index}>{project.documents.find(doc => doc.id === source.documentId)?.name || '项目资料'} · {source.location}<br/>{source.quote}</p>)}</details>
        <div className="production-version-tools"><label>当前候选<select aria-label="当前候选版本" value={candidate?.id || ''} onChange={event => selectCandidate(event.target.value)}><option value="" disabled>选择候选</option>{candidates.map(asset => <option key={asset.id} value={asset.id}>{asset.name} · V{asset.version}{approved?.id === asset.id ? ' · 已批准' : ''}</option>)}</select></label><label>对照版本 / 原图<select value={compareId} onChange={event => setCompareId(event.target.value)}><option value="">不对照</option>{project.assets.filter(asset => isActiveItem(asset) && asset.origin !== 'demo' && asset.id !== candidate?.id).map(asset => <option key={asset.id} value={asset.id}>{asset.name} · V{asset.version}{asset.status === 'source' ? ' · 原图' : ''}</option>)}</select></label></div>
        {candidate ? <>
          <div className={`production-preview ${comparison ? 'comparing' : ''}`}>{comparison && <figure><img src={comparison.url} alt={`对照：${comparison.name}`}/><figcaption>对照 · V{comparison.version}</figcaption></figure>}<figure><img ref={imageRef} src={candidate.url} alt={candidate.name} onLoad={event => { setDecoded({ id: candidate.id, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }); setImageError(''); }} onError={() => setImageError('图片无法载入，请核对原文件后再审核')}/><figcaption>候选 · V{candidate.version}{approved?.id === candidate.id ? ' · 当前交付稿' : ''}</figcaption></figure></div>
          <div className="production-actions"><button className="button secondary" onClick={() => onEdit(candidate)}><Pencil size={14}/>修改这张</button><button className="button secondary" onClick={() => onCanvas(candidate)}><Grid2X2 size={14}/>画布探索</button>{onReviewWithAgent && <button className="button secondary" onClick={() => onReviewWithAgent(candidate, work)}><Users size={14}/>邀请复核</button>}<button className="button secondary" onClick={() => void saveOriginalImage(candidate.url, candidate.name).then(result => { if (result.status === 'error') onNotify(result.error || '保存失败'); }).catch(error => onNotify(error.message))}><Download size={14}/>下载此版本</button></div>
          <div className="production-review"><p>{imageError || sizeIssue || `尺寸已核对：${decoded?.width} × ${decoded?.height}`}</p><label><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)}/>我已核对产品结构、保护区域、语言与准确文案</label><textarea aria-label="审核意见与位置" value={note} onChange={event => setNote(event.target.value)} placeholder="例如：右侧扶手材质待修正；保留背景与标题位置"/>
            <div className="production-actions"><button className="button primary" disabled={!checked || !!sizeIssue || !!imageError || !!work.blocked.length} onClick={() => decision('approved')}><Check size={15}/>采用此版本</button><button className="button secondary" disabled={!note.trim()} onClick={() => decision('rejected')}>记录退回意见</button>{approved && <button className="button secondary" onClick={() => { try { onChange(reviewWork(project, work.key, approved.id, 'withdrawn', note)); } catch (error) { onNotify((error as Error).message); } }}><RotateCcw size={14}/>撤回批准</button>}</div>
          </div>
        </> : <p className="production-empty">此图位还没有候选。制作后会回到这里，也可关联已有作品。</p>}
        <label className="production-attach">关联已有作品<select aria-label="关联已有作品" value="" onChange={event => { const id = event.target.value; onChange({ assets: project.assets.map(asset => asset.id === id ? { ...asset, productionBinding: { key: work.key, specification: work.specification } } : asset) }); selectCandidate(id); }}><option value="">选择未关联的候选</option>{unassigned.map(asset => <option key={asset.id} value={asset.id}>{asset.name} · V{asset.version}</option>)}</select></label>
        <details><summary>审批历史 · {(project.productionReviews || []).filter(review => review.key === work.key).length} 条</summary>{[...(project.productionReviews || [])].reverse().filter(review => review.key === work.key).map(review => <p key={review.id}>{new Date(review.createdAt).toLocaleString('zh-CN')} · {review.decision === 'approved' ? '采用' : review.decision === 'rejected' ? '退回' : '撤回'} · {project.assets.find(asset => asset.id === review.assetId)?.name || review.assetId}<br/>{review.note}</p>)}</details>
      </article></div>
    </>}
    {!!unassigned.length && <details className="production-unassigned"><summary>未关联作品 · {unassigned.length} 张</summary><p>这些作品仍保留在项目内。可先添加图位，再关联对应候选。</p><div>{unassigned.map(asset => <button key={asset.id} onClick={() => onEdit(asset)}><img src={asset.url} alt={asset.name}/><span>{asset.name} · V{asset.version}</span></button>)}</div></details>}
  </section>;
}
