import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project, ModelConfig } from '../types';
import { extractMaxProject, prepareSkillProject, studioCall } from '../studioServices';
import { coordinatorStatus, currentRunAssetStatus } from '../projectCoordinator';
import './Skills.css';
import CoordinatorQuestions from './CoordinatorQuestions';
import RunActivity from './RunActivity';
import WorkflowSteps from './WorkflowSteps';
import RunDeliverables from './RunDeliverables';
import RunUsage from './RunUsage';
import SourceConfirmation from './SourceConfirmation';
import MaterialReadingRecovery from './MaterialReadingRecovery';
import { materialRecoveryView, readingExecutionState } from '../materialRecoveryView';
import { CoordinatorRunContext } from './CoordinatorStage';
import RunRecovery from './RunRecovery';
import RunJournal from './RunJournal';
import RunConversationContent from './RunConversationContent';
export default function SkillRunPanel({ project, models, onChange, onRunChange, workspace, conversation = false }: { project: Project; models: ModelConfig[]; onChange: (patch: Partial<Project>) => void; onRunChange?: (run: any) => void; workspace?: ReactNode; conversation?: boolean }) {
  const [run, setRun] = useState<any>(), [error, setError] = useState(''), [busy, setBusy] = useState(false), [pictures, setPictures] = useState<Record<string, string>>({});
  const [operation, setOperation] = useState(''), [request, setRequest] = useState(''), [assetScope, setAssetScope] = useState(''), [extra, setExtra] = useState(1);
  const latest = useRef(project); latest.current = project;
  const [receivedAt, setReceivedAt] = useState(0);
  const [pendingAction, setPendingAction] = useState('');
  const performing = useRef(false);
  useEffect(() => { if (run) onRunChange?.(run); }, [run, onRunChange]);
  useEffect(() => {
    if (!run?.inputFolders?.length) return;
    const current = latest.current.linkedFolders || (latest.current.linkedFolder ? [latest.current.linkedFolder] : []);
    const added = run.inputFolders.filter((folder: any) => !current.some(item => item.id === folder.id));
    if (added.length) onChange({ linkedFolders: [...current, ...added] });
  }, [run?.inputFolders?.map((folder: any) => folder.id).join(',')]);
  useEffect(() => {
    let alive = true, pending = false;
    const update = async () => { if (!alive || pending || !project.skillRunId) return; pending = true; try { const value = await studioCall('runs.get', { id: project.skillRunId }); if (alive) { setRun(value); setReceivedAt(Date.now()); } } catch (e) { if (alive) setError((e as Error).message); } finally { pending = false; } };
    void update(); const stop = window.studioDesktop?.services?.onEvent(event => { if (event.id === project.skillRunId) void update(); }); const timer = setInterval(() => void update(), 5000);
    return () => { alive = false; stop?.(); clearInterval(timer); };
  }, [project.skillRunId]);
  useEffect(() => { if (!run?.assets?.length) return; let cancelled = false; void (async () => {
    const newAssets = [];
    for (const item of run.assets) {
      const assetId = `skill-${item.attemptId}`; if (latest.current.assets.some(a => a.id === assetId)) continue;
      const url = await studioCall<string>('runs.image', { id: run.id, assetId: item.assetId, attemptId: item.attemptId });
      if (cancelled) return;
      const size = await new Promise<{ width: number; height: number }>((resolve, reject) => { const image = new Image(); image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight }); image.onerror = reject; image.src = url; });
      newAssets.push({ id: assetId, name: item.assetId, url, ...size, version: 1, status: item.reviewed ? 'approved' as const : 'pending' as const, origin: 'workbench' as const, createdAt: new Date().toISOString() });
      setPictures(old => ({ ...old, [item.attemptId]: url }));
    }
    if (!cancelled && newAssets.length) onChange({ assets: [...latest.current.assets, ...newAssets] });
  })().catch(e => setError(String(e))); return () => { cancelled = true; }; }, [run?.assets?.map((a: any) => a.attemptId).join(',')]);
  useEffect(() => {
    if (!run) return;
    const changed = project.assets.some(asset => asset.status !== currentRunAssetStatus(asset, run.assets || []));
    if (changed || run.status === 'complete' && project.stage !== 'complete' || run.status !== 'complete' && project.stage === 'complete') onChange({
      assets: project.assets.map(asset => ({ ...asset, status: currentRunAssetStatus(asset, run.assets || []) })),
      ...(run.status === 'complete' ? { stage: 'complete' as const } : project.stage === 'complete' ? { stage: 'review' as const } : {}),
    });
  }, [run?.updatedAt, project.assets.length]);
  async function perform(action: string, payload: any = {}) { if (performing.current) return false; performing.current = true; setBusy(true); setPendingAction(action); setError(''); try { if (action === 'runs.refresh') { payload.project = await prepareSkillProject(await extractMaxProject(payload.project, '', onChange, undefined, () => latest.current)); if (run?.managed) action = 'coordinator.refresh'; } setRun(await studioCall(action, { id: project.skillRunId, ...payload })); return true; } catch (e) { setError((e as Error).message); return false; } finally { performing.current = false; setBusy(false); setPendingAction(''); } }
  const wait = run?.waiting;
  const unread = materialRecoveryView(run?.coverage).unread;
  const readingRecovery = ['blocked', 'paused'].includes(run?.status) && unread.length > 0;
  const pausing = run?.status === 'paused' && run.workerActive;
  const refreshRequired = run?.failure?.recovery === 'refresh-inputs';
  const mutationBlocked = run?.storage?.state === 'failed' || run?.failure?.kind === 'model_unknown';
  if (conversation) return <CoordinatorRunContext.Provider value={{ run, busy: busy || mutationBlocked, perform }}><RunConversationContent project={project} models={models} run={run} busy={busy} error={error} pendingAction={pendingAction} onRun={setRun} perform={perform} receivedAt={receivedAt}/></CoordinatorRunContext.Provider>;
  return <CoordinatorRunContext.Provider value={{ run, busy: busy || mutationBlocked, perform }}><section className="skill-run" aria-label="项目执行进度"><div className="skill-heading"><div><b>当前执行</b><small>{run?.skillVersion}</small></div><span className="skill-badge">{pausing || pendingAction === 'runs.pause' ? '暂停中' : pendingAction === 'runs.resume' ? '恢复中' : coordinatorStatus[run?.status] || '等待任务'}</span></div>
    <p role="status">{run?.label || '选择资料文件夹并发送项目任务，自动启动完整 Max 流程。'}</p>
    <RunRecovery key={`${run?.id}:${run?.failure?.kind}:${run?.failure?.requestId}`} run={run} busy={busy} perform={perform}/>
    <details className="coordinator-execution-details" open={readingRecovery || !!run?.failure || undefined}><summary>执行记录、资料覆盖与缓存</summary><RunActivity run={run} receivedAt={receivedAt} />
    {run && <MaterialReadingRecovery run={run} pendingAction={pendingAction} />}</details>
    {run && <RunJournal runId={run.id}/>}
    <WorkflowSteps run={run} busy={busy || mutationBlocked} perform={perform} compact={!!workspace} />
    {run?.coordinator && <details className="coordinator-project-summary"><summary>项目范围、模型分工与完成统计</summary><p>当前任务：{run.coordinator.goal}</p><div className="coordinator-current-roles">{run.coordinator.roles.map((role: any) => <span key={role.key}>{role.label} · {role.name}</span>)}</div><div className="coordinator-overview"><div><small>真实参考图</small><strong>{run.coordinator.productReferences} 张</strong></div><div><small>图需 / 准确文案</small><strong>{run.requirements ? `${run.coordinator.requirements} / ${run.coordinator.exactCopies} 项` : '尚在整理资料'}</strong></div><div><small>已选范围 · 独立终检通过</small><strong>{run.coordinator.selectedAssets ? `${run.coordinator.reviewedAssets} / ${run.coordinator.selectedAssets} 张` : '尚未进入批量制作'}</strong><small>{run.coordinator.setReviewPassed ? '整套检查已通过' : '整套检查待完成'}</small></div></div></details>}
    {(error || (!run?.failure && run?.error)) && <p role="alert" className="skill-error">{error || run.error}</p>}
    {run?.workerActive && !busy && <button className="button secondary" onClick={() => perform("runs.stop-wait")}>停止新增调用并中止本地等待</button>}
    {run?.status === "paused" && <p>暂停保留已发出请求的记录。中止本地等待无法撤销服务端生成或收费；结果未知时先查询原请求，不自动重发。</p>}
    {run?.queuePosition > 0 && <p role="status">等待执行 · 排队第 {run.queuePosition} 位 · 同时最多处理 {run.maxConcurrentRuns} 个项目。可以暂停排队，已保存的进度会保留。</p>}
    {run && <div className="skill-actions">{(!workspace || ['blocked','paused'].includes(run.status) || readingRecovery || run.inFlight) && <button className="button secondary" disabled={busy || pausing || refreshRequired && (!!run.inFlight || !!run.workerActive) || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown' && !run.inFlight || ['cancelled', 'complete', 'delivered_unreviewed'].includes(run.status)} onClick={() => refreshRequired ? perform('runs.refresh', { project, models }) : perform(['running', 'queued'].includes(run.status) ? 'runs.pause' : 'runs.resume')}>{refreshRequired ? '更新资料并恢复' : pendingAction === 'runs.pause' || pausing ? '正在暂停，等待当前请求结束' : pendingAction === 'runs.resume' ? '正在恢复已保存进度…' : ['running', 'queued'].includes(run.status) ? `${run.status === 'queued' ? '排队中' : '执行中'} · 暂停新增调用` : run.inFlight ? '查询原请求并恢复' : readingRecovery ? '补读未完成资料' : '继续已保存进度'}</button>}<button className="button secondary" disabled={busy} onClick={() => perform('runs.open')}>打开项目文件</button>{!['running', 'queued'].includes(run.status) && <button className="button secondary" disabled={busy || mutationBlocked || !!run.inFlight || !!run.workerActive} onClick={() => perform('runs.refresh', { project, models })}>重新读取更新资料与配置</button>}<small>{readingExecutionState(run, pendingAction)} · 已记录 {run.attempts} 次生成预占</small></div>}
    <CoordinatorQuestions project={project} models={models} run={run} onRun={setRun} layout="form" disabled={mutationBlocked} />
    {workspace && <details className="project-stage-archive"><summary>阶段资料与结果</summary><div className="coordinator-workspace">{workspace}</div></details>}
    {<>
    {run?.outline && <details open={wait?.kind === 'outline'}><summary>三方向视觉大纲与逐图计划</summary>{run.outline.directions?.directions?.map((direction: any) => <article className="skill-direction" key={direction.direction_id}><h3>{direction.direction_id} · {direction.name || direction.title || direction.core_concept}</h3><p>{direction.core_concept}</p><dl><dt>构图</dt><dd>{direction.visual_organization}</dd><dt>摄影与表达</dt><dd>{direction.photography_or_expression}</dd><dt>套图节奏</dt><dd>{direction.set_rhythm}</dd></dl><p>{Object.values(direction.style_rules || {}).map(String).join('；')}</p></article>)}
      <div className="skill-table-wrap"><table className="skill-table"><thead><tr><th>图片</th><th>用途</th><th>尺寸</th><th>范围</th></tr></thead><tbody>{run.outline.plan?.assets?.map((asset: any) => <tr key={asset.asset_id}><td>{asset.asset_id}</td><td>{asset.purpose}</td><td>{asset.width} × {asset.height} {asset.format}</td><td>{asset.deliverable === false ? '风格预览' : '独立成品'}</td></tr>)}</tbody></table></div>
      <p>源文件范围：{run.settings.source_export?.enabled ? run.settings.source_export.asset_ids.includes("*") ? "最终选定方向的全部独立成品；逐图确认后处理" : run.settings.source_export.asset_ids.join("、") : "关闭"}</p><h3>需求与完整文案</h3>{run.requirements?.map((item: any) => <p key={item.requirement_id}><b>{item.requirement_id} · {item.status === 'proposed' ? '待确认建议' : '资料要求'}</b> {item.text}</p>)}{run.copies?.map((item: any) => <p key={item.copy_id}><b>{item.copy_id} · {item.language}</b> {item.text}</p>)}<p>产品保护项：{run.protections?.map((item: any) => typeof item === 'string' ? item : JSON.stringify(item)).join('；')}</p><p>预算上限：每逻辑资产 {({ S: 4, A: 3, B: 2, C: 2 } as Record<string, number>)[run.settings.grade]} 次，样图、失败和返修共用额度。API：{models.find(m => m.id === run.settings.imageModelId)?.name || run.settings.generation_route}。</p>
      <details><summary>完整控制记录</summary><pre>{JSON.stringify(run.outline, null, 2)}</pre></details></details>}
    {run?.assets?.length > 0 && <div className="skill-samples">{run.assets.filter((item: any) => !run.sampleAssetIds?.length || run.sampleAssetIds.includes(item.assetId)).map((item: any) => { const src = pictures[item.attemptId] || project.assets.find(a => a.id === `skill-${item.attemptId}`)?.url; return <article key={item.attemptId}>{src && <img src={src} alt={item.assetId} />}<b>{item.assetId}</b><small>{item.reviewed ? '当前版本独立终检通过' : item.selfChecked ? '样图自检通过 · 尚未终检' : '待审核'}</small></article>; })}</div>}
    <RunDeliverables run={run} busy={busy} onPartial={() => void perform('runs.control', { action: 'export-partial' })} onProbe={asset => void perform('runs.control', { action: 'authorize-probe', value: { assetId: asset.assetId, version: asset.probeVersion } })} />
    </>}
    {run && <RunUsage runId={run.id} />}
    {wait?.kind === 'source' && <SourceConfirmation run={run} disabled={busy || mutationBlocked} perform={perform}/>}
    {run && run.status !== 'running' && <details><summary>修订、预算与明确覆盖</summary><label className="field">操作<select value={operation} onChange={e => setOperation(e.target.value)}><option value="">选择操作</option><option value="revise">修改当前范围内的设计</option><option value="extend">追加指定资产生成额度</option><option value="cancel">取消后续执行（保留已有结果）</option><option value="export-partial">导出当前合格图片</option><option value="research">明确跳过外部研究</option><option value="samples">明确跳过代表图</option><option value="final_review">明确要求未审核交付</option>{run.inFlight && <option value="resolve-unknown">已核对服务商未生成结果</option>}</select></label>
      {['revise', 'extend'].includes(operation) && <label className="field">受影响资产 ID（逗号分隔）<input value={assetScope} onChange={e => setAssetScope(e.target.value)} /></label>}
      {operation === 'extend' && <label className="field">每项追加次数（首项作为试修图）<input type="number" min={1} max={20} value={extra} onChange={e => setExtra(Number(e.target.value))} /></label>}
      {operation && operation !== 'export-partial' && <label className="field">明确说明<textarea value={request} onChange={e => setRequest(e.target.value)} placeholder="写明修改要求、跳过原因或已核对的服务商结果" /></label>}
      {operation && <button className="button secondary" disabled={busy || mutationBlocked || operation !== 'export-partial' && !request.trim()} onClick={() => operation === 'cancel' ? perform('runs.cancel') : perform('runs.control', { action: ['research', 'samples', 'final_review'].includes(operation) ? 'skip' : operation, value: { request, reason: request, observations: request, confirmedNoOutput: operation === 'resolve-unknown', stage: operation, assetIds: assetScope.split(',').map(s => s.trim()).filter(Boolean), pilotAssetId: assetScope.split(',')[0].trim(), count: extra } })}>确认具体操作</button>}
    </details>}
    {run?.coverage && <details open={readingRecovery || undefined}><summary>资料读取覆盖记录{unread.length > 0 ? ` · ${unread.length} 个文件未完成` : ''}</summary>{run.coverage.map((row: any, i: number) => <p key={i}>{row.file}：{row.total ? `已读 ${row.analyzed ?? 0}/${row.total} 个片段` : row.readError ? '尚未解析' : '无可分析片段'}{row.warnings?.length > 0 ? ` · ${row.warnings.join('；')}` : ''}</p>)}</details>}
  </section></CoordinatorRunContext.Provider>;
}
