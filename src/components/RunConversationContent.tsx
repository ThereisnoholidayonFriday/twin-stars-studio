import type { ModelConfig, Project } from '../types';
import SourceConfirmation from './SourceConfirmation';
import BudgetConfirmation from './BudgetConfirmation';
import CoordinatorQuestions from './CoordinatorQuestions';
import RunRecovery from './RunRecovery';
import RunDeliverables from './RunDeliverables';
import WorkflowSteps from './WorkflowSteps';
import { runConversationView } from '../runConversationView';

/** The real run owns every transition. Internal records live in project settings. */
export default function RunConversationContent({ project, models, run, busy, error, pendingAction, onRun, perform }: {
  project: Project; models: ModelConfig[]; run: any; busy: boolean; error: string;
  pendingAction: string; onRun: (run: any) => void; perform: (action: string, payload?: any) => Promise<boolean>;
}) {
  if (!run) return <p role={error ? 'alert' : 'status'}>{error || '正在恢复项目记录…'}</p>;
  const blocked = busy || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown';
  const view = runConversationView(run, pendingAction);
  const leader = run.coordinator?.roles?.find((role: any) => role.key === 'analysisModelId')?.name
    || models.find(model => model.id === (run.settings?.analysisModelId || project.coordinator?.analysisModelId || project.activeChatModelId))?.name;
  return <article className="project-agent-message project-run-summary" aria-label="项目最新进展">
    <header><span className="project-agent-mark">✦</span><strong>项目主导</strong>{leader && <small>{leader}</small>}</header>
    <div className="project-progress-line" role="status"><h3>{view.title}</h3>
      {['running', 'queued'].includes(run.status) && <button className="button secondary" disabled={busy} onClick={() => void perform('runs.pause')}>{pendingAction === 'runs.pause' ? '正在暂停…' : '暂停'}</button>}
    </div>
    {view.progress && <p className="project-progress-count">{view.progress}</p>}
    {(error || !run.failure && run.error) && <p role="alert">{error || run.error}</p>}
    <RunRecovery key={`${run.id}:${run.failure?.kind}:${run.failure?.requestId}`} run={run} busy={busy} perform={perform} compact/>
    {['blocked', 'paused'].includes(run.status) && <button className="button secondary" disabled={busy || run.workerActive || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown' && !run.inFlight} onClick={() => void perform('runs.resume')}>{run.inFlight ? '查询原请求并恢复' : run.failure?.kind === 'parse' ? '补读未完成资料' : '继续执行'}</button>}
    {run.waiting?.kind === 'stage' && <WorkflowSteps run={run} busy={blocked} perform={perform} compact/>}
    <CoordinatorQuestions project={project} models={models} run={run} onRun={onRun} layout="form" disabled={blocked || run.workerActive}/>
    {!['outline','direction'].includes(run.waiting?.kind) && <RunDeliverables run={run} busy={blocked} compact onPartial={() => void perform('runs.control', { action: 'export-partial' })} onProbe={asset => void perform('runs.control', { action: 'authorize-probe', value: { assetId: asset.assetId, version: asset.probeVersion } })}/>}
    {run.waiting?.kind === 'source' && <SourceConfirmation run={run} disabled={blocked} perform={perform}/>}
    <BudgetConfirmation key={run.budgetVersion} run={run} disabled={blocked || run.workerActive} perform={perform}/>
  </article>;
}
