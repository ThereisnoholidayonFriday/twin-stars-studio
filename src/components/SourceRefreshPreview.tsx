export type RefreshPreview = {
  version: string; runId: string; canConfirm: boolean;
  files: { key: string; name: string; status: string; reasons?: string[]; before?: any; after?: any }[];
  summary?: Record<string, number>; migration?: { required: boolean; description?: string };
  affected?: { explanation?: string; retained?: unknown; controls?: unknown; approvals?: unknown; currentApprovedAssetIds?: string[] };
  additionalAnalysis?: { required: boolean; candidateFiles?: unknown; removedSources?: unknown; exactCalls?: number | null; exactCost?: number | null; explanation?: string };
  blockers?: unknown[]; warnings?: unknown[];
};
const labels: Record<string, string> = { changed: '已变化', reused: '可复用', added: '新增', removed: '已移除', unreadable: '无法读取' };
const names: Record<string, string> = { existing_images: '已有图片', attempt_history: '尝试历史', generation_budget: '生成额度账目', source_operation_budget: '源文件操作额度', unrelated_valid_results: '无关的有效结果', product_master: '产品事实', requirements: '图需', copy_master: '准确文案', research: '研究', aesthetics: '视觉规范', directions: '视觉方向', typography: '字体排版', plan: '逐图计划', prompt_source: '提示词依据', prompt_package: '提示词包', production: '制作范围', source_export: '源文件范围', options: '制作选项' };
const text = (value: unknown): string => Array.isArray(value) ? value.map(text).join('、') || '无' : typeof value === 'string' ? names[value] || value : value === undefined ? '未提供' : JSON.stringify(value);
export default function SourceRefreshPreview({ preview, busy, stale, onConfirm, onCancel }: { preview: RefreshPreview; busy: boolean; stale: boolean; onConfirm: () => void; onCancel: () => void }) {
  return <section className="coordinator-recovery source-refresh-preview" aria-label="资料更新预览">
    <h3>先核对资料变更，再恢复流程</h3>
    <p>此处只检查本机资料，尚未发起模型分析或生成。</p>
    <p>{Object.entries(preview.summary || {}).map(([key, count]) => `${labels[key] || key} ${count} 份`).join(' · ')}</p>
    {preview.migration?.required && <p>解析版本迁移：{preview.migration.description}</p>}
    {preview.affected && <><p>{preview.affected.explanation}</p><details><summary>保留的结果与需重新核对的范围</summary><p>保留：{text(preview.affected.retained)}</p><p>待重新核对的资料：{text(preview.affected.controls)}</p><p>待重新核对的确认记录：{text(preview.affected.approvals)}</p>{preview.affected.currentApprovedAssetIds?.length ? <p>当前批准的图片范围：{preview.affected.currentApprovedAssetIds.join('、')}。此预览不代表这些图片已失效或需要重新生成。</p> : null}</details></>}
    {preview.additionalAnalysis && <p>后续分析：{preview.additionalAnalysis.explanation}。可能消耗 {preview.additionalAnalysis.exactCalls ?? '尚无法精确估计'} 次调用；费用 {preview.additionalAnalysis.exactCost ?? '未知，需以服务商返回或账单为准'}。</p>}
    <details open><summary>逐文件变化与来源片段</summary>{preview.files.map(file => <article key={file.key}><strong>{file.name} · {labels[file.status] || file.status}</strong>{file.reasons?.length ? <p>{file.reasons.join('；')}</p> : null}{file.status !== 'reused' && <details><summary>原记录与当前资料对比</summary>{(['before', 'after'] as const).map(key => <div key={key}><b>{key === 'before' ? '原记录' : '当前资料'}</b><p>{file[key]?.fileSha256 || '没有文件记录'}{file[key]?.error ? ` · ${file[key].error}` : ''}</p><p>{file[key]?.snippet?.locator}</p><pre>{file[key]?.snippet?.text || '无可展示的文字片段'}</pre>{file[key]?.snippet?.truncated && <small>仅展示定位片段，不代表全文。</small>}</div>)}</details>}</article>)}</details>
    {preview.warnings?.map((warning, index) => <p key={index}>{text(warning)}</p>)}
    {preview.blockers?.map((blocker, index) => <p role="alert" key={index}>{text(blocker)}</p>)}
    {stale && <p role="alert">当前资料或模型配置已变化，请关闭后重新预览。</p>}
    <div className="skill-actions"><button className="button primary" disabled={busy || stale || !preview.canConfirm} onClick={onConfirm}>确认变更范围并更新资料</button><button className="button secondary" disabled={busy} onClick={onCancel}>取消本次更新</button></div>
  </section>;
}
