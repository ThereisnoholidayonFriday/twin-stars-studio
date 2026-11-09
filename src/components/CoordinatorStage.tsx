import { createContext, useContext } from 'react';
import type { Project, Stage } from '../types';
import RunDeliverables, { RunImagePreview } from './RunDeliverables';

export const CoordinatorRunContext = createContext<{ run: any; busy: boolean; perform: (action: string, payload?: any) => Promise<boolean> } | null>(null);

/** Browsing a stage reads the same run; it never advances or restarts execution. */
export default function CoordinatorStage({ stage, project }: { stage: Stage; project: Project }) {
  const context = useContext(CoordinatorRunContext);
  if (!context?.run) return <p role="status">正在读取已保存的阶段记录…</p>;
  const { run, busy, perform } = context;
  const plan = run.outline?.plan?.assets || [];
  const directions = run.outline?.directions?.directions || [];
  const empty = (text: string) => <div className="coordinator-stage-empty"><strong>{text}</strong><p>当前执行进度保留在上方，阶段完成后会在这里显示实际结果。</p></div>;
  return <section className="coordinator-stage-content" aria-label="本阶段结果">
    {stage === 'intake' && <details><summary>读取结论与来源</summary>
      {run.briefDefaults && <p>{[run.briefDefaults.product_name, run.briefDefaults.platform, run.briefDefaults.language].filter(Boolean).join(' · ')}</p>}
      {run.requirements?.map((item: any) => <p key={item.requirement_id}><b>{item.requirement_id} · {item.status === 'proposed' ? '待确认建议' : '资料要求'}</b> {item.text}</p>)}
      {run.copies?.map((item: any) => <p key={item.copy_id}><b>{item.copy_id} · {item.language}</b> {item.text}</p>)}
      <p>产品保护项：{run.protections?.map((item: any) => typeof item === 'string' ? item : JSON.stringify(item)).join('；') || '尚未生成'}</p>
      {run.evidence && <pre>{run.evidence}</pre>}
    </details>}
    {stage === 'research' && <><h2>研究与洞察</h2>{run.research?.length ? run.research.map((source: any, index: number) => <article className="coordinator-source" key={index}><a href={/^https?:\/\//.test(source.url) ? source.url : undefined} target="_blank" rel="noreferrer">{source.title || source.url}</a><p>{source.failed || source.visual_observation || source.excerpt}</p></article>) : empty('尚无已完成的研究记录')}{run.briefDefaults?.gaps?.length > 0 && <p>待补充：{run.briefDefaults.gaps.join('；')}</p>}</>}
    {stage === 'directions' && <><h2>三方向方案</h2>{directions.length ? <div className="coordinator-direction-grid">{directions.map((direction: any) => <article className="skill-direction" key={direction.direction_id}><h3>{direction.direction_id} · {direction.name || direction.title}</h3><p>{direction.core_concept}</p><dl><dt>构图</dt><dd>{direction.visual_organization}</dd><dt>摄影与表达</dt><dd>{direction.photography_or_expression}</dd><dt>套图节奏</dt><dd>{direction.set_rhythm}</dd></dl><p>{Object.values(direction.style_rules || {}).map(String).join('；')}</p></article>)}</div> : empty('正在等待资料、研究和方案结果')}
      {!!plan.length && <div className="skill-table-wrap"><table className="skill-table"><thead><tr><th>图片</th><th>用途</th><th>规格</th><th>范围</th></tr></thead><tbody>{plan.map((asset: any) => <tr key={asset.asset_id}><td>{asset.asset_id}</td><td>{asset.purpose}</td><td>{asset.width} × {asset.height} {asset.format}</td><td>{asset.deliverable === false ? '风格预览' : '独立成品'}</td></tr>)}</tbody></table></div>}</>}
    {stage === 'samples' && <><h2>代表图与方向</h2><p>在上方确认卡选择方向；这里保留当前真实图片和检查结果。</p><div className="coordinator-sample-grid">{(run.assets || []).filter((asset: any) => !run.sampleAssetIds?.length || run.sampleAssetIds.includes(asset.assetId)).map((asset: any) => { const image = project.assets.find(item => item.id === `skill-${asset.attemptId}`); return <article key={asset.attemptId}>{image?.url && <img src={image.url} alt={asset.assetId}/>}<b>{asset.directionId} · {asset.assetId}</b><small>{asset.selfChecked ? '样图自检通过' : '等待自检'}{asset.reviewed ? ' · 独立终检通过' : ''}</small><RunImagePreview runId={run.id} asset={asset}/></article>; })}</div>{!run.assets?.length && empty('代表图尚未生成')}</>}
    {['production', 'review'].includes(stage) && <><RunDeliverables run={run} busy={busy} onPartial={() => void perform('runs.control', { action: 'export-partial' })} onProbe={asset => void perform('runs.control', { action: 'authorize-probe', value: { assetId: asset.assetId, version: asset.probeVersion } })} onRevise={(assetIds, request) => perform('runs.control', { action: 'revise', value: { assetIds, request } })}/>{!run.assetTasks?.length && empty('制作清单尚未生成')}</>}
  </section>;
}
