import { useState } from 'react';
import { materialRecoveryView } from '../materialRecoveryView';

const labels: Record<string, string> = { storage: '本机保存未完成', parse: '文件解析未完成', model_unknown: '模型请求结果待核对', model: '模型服务返回错误', validation: '返回结果未通过校验', authorization: '目录访问需要处理', interrupted: '上次执行被中断', execution: '流程需要处理' };
export default function RunRecovery({ run, busy, perform, compact = false }: { run: any; busy: boolean; perform: (action: string, payload?: any) => Promise<boolean>; compact?: boolean }) {
  const [confirmed, setConfirmed] = useState(false);
  const failure = run?.failure;
  if (!failure && run?.storage?.state !== 'failed') return null;
  const storage = run.storage?.state === 'failed' || failure?.kind === 'storage';
  const unread = materialRecoveryView(run.coverage).unread;
  const message = compact && failure?.kind === 'parse' && unread.length
    ? `${unread.length} 个文件未读完，已保留完成的内容。请检查文件后补读。`
    : failure?.message || '最近一次写入尚未提交。当前显示最后确认保存的进度。';
  if (compact && !storage && failure?.kind === 'parse') return <section className="coordinator-recovery coordinator-recovery-compact" aria-label="问题与处理方案"><p role="alert">{message}</p><small>{[...new Set(unread.map(row => row.file))].slice(0, 3).join('、')}{unread.length > 3 ? ' 等' : ''}</small>{unread.some(row => row.warnings.some(warning => warning.startsWith('附件为空'))) && <p>请在项目素材中移除空附件或上传有效文件，然后发送“更新资料”。</p>}</section>;
  return <section className={'coordinator-recovery' + (compact ? ' coordinator-recovery-compact' : '')} aria-label="问题与处理方案">
    <h3>{storage ? labels.storage : failure?.recovery === 'refresh-inputs' ? '资料需要重新解析' : labels[failure.kind] || '流程需要处理'}</h3>
    <p role="alert">{compact ? message.slice(0, 240) + (message.length > 240 ? '…（完整原因见项目设置的执行记录）' : '') : message}</p>
    {failure?.recovery === 'refresh-inputs' && <p>更新将重新检查当前关联文件夹和项目资料，包含源文件的新增或修改；原始记录保留，受影响的方案需重新确认。可能需要重新分析发生变化的资料。</p>}
    {compact && unread.length > 0 && <small>{[...new Set(unread.map(row => row.file))].slice(0, 3).join('、')}{unread.length > 3 ? ' 等' : ''}</small>}
    {storage ? <><p>先提交已保留的结果，再继续流程。此操作只恢复保存，不重新分析或生图。</p><button className="button primary" disabled={busy || run.workerActive} onClick={() => void perform('runs.retry-save')}>{busy ? '正在处理…' : run.storage?.recoverable ? '仅重试保存结果' : '重新检查存储'}</button>{!run.storage?.recoverable && <p>没有可校验的待提交结果。重新检查只验证本机写入并恢复为暂停；未保存的结果不会被标记为已恢复。</p>}</> : failure?.kind === 'model_unknown' ? <><p>尚不能确认原请求是否完成。先核对服务商记录；直接重复请求可能产生第二次费用。</p>{failure.requestId && <p>请求记录：{failure.requestId}</p>}{!run.inFlight && failure.requestId && <><label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> 我已核对，允许发起一次新的分析请求</label><button className="button secondary" disabled={busy || !confirmed || run.workerActive} onClick={() => void perform('runs.control', { action: 'retry-text-request', value: { requestId: failure.requestId, confirmed: true } }).then(ok => { if (ok) setConfirmed(false); })}>确认后重试这次分析</button></>}</> : failure?.recovery === 'refresh-inputs' ? null : <p>{failure?.kind === 'parse' ? '检查对应文件能否打开，补读只处理缺失片段。' : failure?.kind === 'authorization' ? '从项目资料中核对已授权目录、文件状态与读写范围。' : failure?.kind === 'validation' ? '已保留有效结果，修复校验问题后再恢复当前步骤。' : '保留有效缓存，处理上述问题后从当前步骤继续。'}</p>}
    {!compact && run.storage?.lastCommittedAt && <small>上次确认保存：{new Date(run.storage.lastCommittedAt).toLocaleString('zh-CN')}</small>}
  </section>;
}
