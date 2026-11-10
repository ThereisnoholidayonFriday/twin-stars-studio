import type { ModelConfig, Project } from '../types';
import SourceConfirmation from './SourceConfirmation';
import BudgetConfirmation from './BudgetConfirmation';
import CoordinatorQuestions from './CoordinatorQuestions';
import RunRecovery from './RunRecovery';
import RunJournal from './RunJournal';
import RunDeliverables from './RunDeliverables';
import RunUsage from './RunUsage';
import MaterialReadingRecovery from './MaterialReadingRecovery';

/** Conversation presentation of the authoritative run. No local stage advancement. */
export default function RunConversationContent({ project, models, run, busy, error, pendingAction, onRun, perform }: {
  project: Project; models: ModelConfig[]; run: any; busy: boolean; error: string;
  pendingAction: string; onRun: (run: any) => void; perform: (action: string, payload?: any) => Promise<boolean>;
}) {

  if (!run) return <p role="status">正在恢复项目记录…</p>;
  const blocked = busy || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown';
  return <article className="project-agent-message" aria-label="项目最新进展">
    <header><span className="project-agent-mark">✦</span>Twin Stars <small>项目</small></header>
    <p role="status">{run.label}</p>
    {(error || !run.failure && run.error) && <p role="alert">{error || run.error}</p>}
    <RunRecovery key={`${run.id}:${run.failure?.kind}:${run.failure?.requestId}`} run={run} busy={busy} perform={perform}/>
    {['blocked', 'paused'].includes(run.status) && <button className="button secondary" disabled={busy || run.workerActive || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown' && !run.inFlight} onClick={() => void perform('runs.resume')}>{run.inFlight ? '查询原请求并恢复' : '处理后恢复执行'}</button>}
    {run.coverage?.length > 0 && <details><summary>资料读取 · {run.coverage.length} 个文件</summary>{run.coverage.map((row: any, i: number) => <p key={i}>{row.file} · {row.total ? `${row.analyzed || 0} / ${row.total} 个片段` : row.readError ? '尚未解析' : '无可分析片段'}{row.warnings?.length ? ` · ${row.warnings.join('；')}` : ''}</p>)}<MaterialReadingRecovery run={run} pendingAction={pendingAction}/></details>}
    {run.outline && !['outline','direction'].includes(run.waiting?.kind) && <details><summary>查看视觉方案与逐图要求</summary>{run.outline.directions?.directions?.map((direction: any) => <div key={direction.direction_id}><h3>{direction.direction_id} · {direction.name || direction.title}</h3><p>{direction.core_concept}</p><p>{direction.visual_organization} · {direction.photography_or_expression}</p></div>)}{run.outline.plan?.assets?.map((asset: any) => <p key={asset.asset_id}>{asset.asset_id} · {asset.purpose} · {asset.width} × {asset.height}</p>)}{run.copies?.map((copy: any) => <p key={copy.copy_id}>{copy.language} · {copy.text}</p>)}</details>}
    {run.research?.length > 0 && <details><summary>研究来源与观察</summary>{run.research.map((row:any,i:number)=><div key={i}><p>{row.url || row.source || row.title}</p><p>{row.excerpt}</p>{row.visual_observation && <p>{typeof row.visual_observation==='string'?row.visual_observation:JSON.stringify(row.visual_observation)}</p>}</div>)}</details>}
    <CoordinatorQuestions project={project} models={models} run={run} onRun={onRun} layout="form" disabled={blocked}/>
    {!['outline','direction'].includes(run.waiting?.kind) && <RunDeliverables run={run} busy={blocked} onPartial={() => void perform('runs.control', { action: 'export-partial' })} onProbe={asset => void perform('runs.control', { action: 'authorize-probe', value: { assetId: asset.assetId, version: asset.probeVersion } })}/>}
    {run.waiting?.kind === 'source' && <SourceConfirmation run={run} disabled={blocked} perform={perform}/>}
    <BudgetConfirmation key={run.budgetVersion} run={run} disabled={blocked || run.workerActive} perform={perform}/>
    <details className="project-run-evidence"><summary>读取、执行与审核明细</summary><RunJournal runId={run.id}/><RunUsage runId={run.id}/><button className="button secondary" disabled={busy} onClick={() => void perform('runs.open')}>打开项目文件</button></details>
  </article>;
}
