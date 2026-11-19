import { useRef, useState } from 'react';
import { materialRecoveryView } from '../materialRecoveryView';
import { AnalysisBudgetSummary, type AnalysisBudget } from './RunUsage';
import { sharedSourceReady } from '../runRecoveryState';

function FailureDetails({ details }: { details: any }) {
  const rows = Array.isArray(details) ? details : [details];
  return <details><summary>来源、原句与校验差异</summary>{rows.map((entry: any, index: number) => <div key={index}>
    {(entry.file || entry.locator || entry.sourceReference) && <p>来源：{[entry.file, entry.locator, typeof entry.sourceReference === 'string' ? entry.sourceReference : undefined].filter(Boolean).join(' · ')}</p>}
    {(entry.location || entry.role || entry.field || entry.identity) && <p>冲突位置：{[entry.location, entry.role, entry.field, entry.identity].filter(Boolean).join(' · ')}</p>}
    {entry.previewTruncated && <p>仅显示前 4000 字符；完整内容仍在原始页中，哈希用于区分两侧，不代表任一侧正确。</p>}
    {entry.locations && <p>位置：{typeof entry.locations === 'string' ? entry.locations : JSON.stringify(entry.locations)}</p>}
    {entry.expected !== undefined && <><strong>{entry.comparisonKind === 'accepted-vs-incoming' ? '已保留值（不等于已证实原文）' : '来源原句'}</strong><pre>{String(entry.expected)}</pre></>}
    {entry.actual !== undefined && <><strong>{entry.comparisonKind === 'accepted-vs-incoming' ? '新响应提出的值' : '生成文案'}</strong><pre>{String(entry.actual)}</pre></>}
    {entry.quote !== undefined && <><strong>引用片段</strong><pre>{String(entry.quote)}</pre></>}
    <details><summary>完整校验记录</summary><pre>{JSON.stringify(entry, null, 2)}</pre></details>
  </div>)}</details>;
}

function ExtendAnalysisBudget({ run, busy, perform }: { run: any; busy: boolean; perform: (action: string, payload?: any) => Promise<boolean> }) {
  const [calls, setCalls] = useState(0), [tokens, setTokens] = useState(0), [retries, setRetries] = useState(0);
  const budget = run.analysisBudget as AnalysisBudget | undefined;
  if (!budget) return null;
  const values = { calls, tokens, retries }, valid = Object.values(values).every(value => Number.isSafeInteger(value) && value >= 0) && Object.values(values).some(value => value > 0);
  const additional = Object.fromEntries(Object.entries(values).filter(([, value]) => value > 0));
  return <div aria-label="追加分析预算"><AnalysisBudgetSummary budget={budget}/><p>追加仅增加本任务的分析额度，已有使用记录不清零。费用仍以服务商账单为准。</p><div className="skill-actions">{([{ key: 'calls', label: '追加调用次数', value: calls, change: setCalls }, { key: 'tokens', label: '追加 Token 预算', value: tokens, change: setTokens }, { key: 'retries', label: '追加重试次数', value: retries, change: setRetries }] as const).map(field => <label key={field.key}>{field.label}<input type="number" min="0" step="1" value={field.value} onChange={event => field.change(Number(event.target.value))}/></label>)}</div><button className="button secondary" disabled={busy || run.workerActive || !valid} onClick={() => void perform('runs.control', { action: 'extend-analysis-budget', value: { version: budget.version, ...additional } })}>确认追加上述分析额度</button></div>;
}

const labels: Record<string, string> = { storage: '本机保存未完成', parse: '文件解析未完成', model_unknown: '模型请求结果待核对', model: '模型服务返回错误', validation: '返回结果未通过校验', authorization: '目录访问需要处理', interrupted: '上次执行被中断', execution: '流程需要处理' };
export default function RunRecovery({ run, busy, perform, compact = false }: { run: any; busy: boolean; perform: (action: string, payload?: any) => Promise<boolean>; compact?: boolean }) {
  const [confirmedRequest, setConfirmedRequest] = useState('');
  const submittingRetry = useRef(false);
  const requestIdentity = JSON.stringify([run?.id, run?.failure?.kind, run?.failure?.requestId, run?.failure?.ownerRunId || run?.failure?.metadata?.ownerRunId]);
  const confirmed = !!run?.failure?.requestId && confirmedRequest === requestIdentity;
  const setConfirmed = (value: boolean) => setConfirmedRequest(value ? requestIdentity : '');
  const failure = run?.failure;
  if (!failure && run?.storage?.state !== 'failed') return null;
  const storage = run.storage?.state === 'failed' || failure?.kind === 'storage';
  const ownerRunId = failure?.ownerRunId || failure?.metadata?.ownerRunId;
  const ownerProjectId = failure?.ownerProjectId || failure?.metadata?.ownerProjectId;
  const sharedUnknown = failure?.kind === 'model_unknown' && ownerRunId && ownerRunId !== run.id;
  const sharedReady = sharedSourceReady(run);
  const unread = materialRecoveryView(run.coverage).unread;
  const message = sharedReady ? '共享结果已就绪，可继续当前项目读取已完成结果' : compact && failure?.kind === 'parse' && unread.length
    ? `${unread.length} 个文件未读完，已保留完成的内容。请检查文件后补读。`
    : failure?.message || '最近一次写入尚未提交。当前显示最后确认保存的进度。';
  if (compact && !storage && failure?.kind === 'parse' && !failure.details && !run.failureChain?.length && !run.recoveryIssue) return <section className="coordinator-recovery coordinator-recovery-compact" aria-label="问题与处理方案"><p role="alert">{message}</p><small>{[...new Set(unread.map(row => row.file))].slice(0, 3).join('、')}{unread.length > 3 ? ' 等' : ''}</small>{unread.some(row => row.warnings.some(warning => warning.startsWith('附件为空'))) && <p>请在项目素材中移除空附件或上传有效文件，然后发送“更新资料”。</p>}</section>;
  return <section className={'coordinator-recovery' + (compact ? ' coordinator-recovery-compact' : '')} aria-label="问题与处理方案">
    <h3>{storage ? labels.storage : sharedReady ? '共享结果已就绪' : failure?.recovery === 'refresh-inputs' ? '资料需要重新解析' : labels[failure.kind] || '流程需要处理'}</h3>
    <p role="alert">{compact ? message.slice(0, 240) + (message.length > 240 ? '…（完整原因见项目设置的执行记录）' : '') : message}</p>
    {failure?.recovery === 'refresh-inputs' && <p>更新将重新检查当前关联文件夹和项目资料，包含源文件的新增或修改；原始记录保留，受影响的方案需重新确认。可能需要重新分析发生变化的资料。</p>}
    {compact && unread.length > 0 && <small>{[...new Set(unread.map(row => row.file))].slice(0, 3).join('、')}{unread.length > 3 ? ' 等' : ''}</small>}
    {storage ? <><p>先提交已保留的结果，再继续流程。此操作只恢复保存，不重新分析或生图。</p><button className="button primary" disabled={busy || run.workerActive} onClick={() => void perform('runs.retry-save')}>{busy ? '正在处理…' : run.storage?.recoverable ? '仅重试保存结果' : '重新检查存储'}</button>{!run.storage?.recoverable && <p>没有可校验的待提交结果。重新检查只验证本机写入并恢复为暂停；未保存的结果不会被标记为已恢复。</p>}</> : failure?.kind === 'model_unknown' ? <>{sharedReady ? <details><summary>原请求状态记录</summary><p>{failure.message}</p></details> : <p>尚不能确认原请求是否完成。先核对服务商记录；直接重复请求可能产生第二次费用。</p>}{failure.requestId && <p>请求记录：{failure.requestId}</p>}{sharedReady ? <p>继续执行将复用原任务已完成的分析结果，不授权发起新的分析请求。</p> : sharedUnknown ? <p>该共享资料请求由项目 {ownerProjectId || '（见任务记录）'} 的任务 {ownerRunId} 发出。请切换到该项目核对并恢复原任务；当前项目等待共享结果，不另发请求。</p> : !run.inFlight && failure.requestId && <><label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> 我已核对，允许发起一次新的分析请求</label><button className="button secondary" disabled={busy || !confirmed || run.workerActive} onClick={async () => { if (!confirmed || submittingRetry.current || busy || run.workerActive) return; submittingRetry.current = true; setConfirmed(false); try { await perform('runs.control', { action: 'retry-text-request', value: { requestId: failure.requestId, confirmed: true } }); } finally { submittingRetry.current = false; } }}>确认后重试这次分析</button></>}</> : failure?.recovery === 'extend-analysis-budget' ? <ExtendAnalysisBudget key={run.analysisBudget?.version} run={run} busy={busy} perform={perform}/> : failure?.recovery === 'refresh-inputs' ? null : <p>{failure?.kind === 'parse' ? '检查对应文件能否打开，补读只处理缺失片段。' : failure?.kind === 'authorization' ? '从项目资料中核对已授权目录、文件状态与读写范围。' : failure?.kind === 'validation' ? '已保留有效结果，修复校验问题后再恢复当前步骤。' : '保留有效缓存，处理上述问题后从当前步骤继续。'}</p>}
    {failure?.recovery === 'review-source-conflict' && <p>先比较两侧内容与来源。若原资料有误，请修正原资料后预览更新范围；若只是新响应与已保存内容矛盾，不要为了继续而修改真实资料。此处不会自动选择任一侧，重复继续也不会消除冲突。旧版缺少双侧记录时，只能查看原始保存页，不推测缺失内容。</p>}
    {failure?.code === 'CONTROL_BIND_REJECTED' && <p>已保留当前候选与全部完成页面。再次继续只会对同一候选重新校验，不会自动修复内容，也不会因此整批重新调用模型。请先查看完整校验记录，处理对应冲突；不要反复点击继续。此处不提供自动覆盖事实或批准的操作。</p>}
    {failure?.details && <FailureDetails details={failure.details}/>}
    {(run.failureChain?.length > 0 || run.recoveryIssue) && <details><summary>原始故障与恢复记录</summary>{run.failureChain?.map((entry: any, index: number) => <article key={index}><p>{entry.code || entry.kind}：{entry.message}</p>{entry.details && <FailureDetails details={entry.details}/>}</article>)}{run.recoveryIssue && <><p>当前恢复阻塞：{run.recoveryIssue.message || JSON.stringify(run.recoveryIssue)}</p>{run.recoveryIssue.details && <FailureDetails details={run.recoveryIssue.details}/>}</>}</details>}
    {!compact && run.storage?.lastCommittedAt && <small>上次确认保存：{new Date(run.storage.lastCommittedAt).toLocaleString('zh-CN')}</small>}
  </section>;
}
