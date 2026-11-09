import { materialRecoveryView, readingExecutionState, type ReadingCoverageRow, type ReadingRunState } from '../materialRecoveryView';
import './MaterialReadingRecovery.css';

export default function MaterialReadingRecovery({ run, pendingAction }: { run: ReadingRunState & { coverage?: ReadingCoverageRow[]; evidencePackage?: { records: number; packets: number } }; pendingAction: string }) {
  const reading = materialRecoveryView(run.coverage);
  const showUnread = reading.unread.length > 0 && ['blocked', 'running', 'queued', 'paused'].includes(run.status || '');
  if (!showUnread && !run.evidencePackage) return null;
  const state = readingExecutionState(run, pendingAction);
  return <section className="material-recovery" aria-label="资料补读诊断">
    <header><strong>{showUnread ? '资料读取尚未完成' : '资料证据已保存'}</strong><span data-state={state}>{state}</span></header>
    {showUnread && <>
      <p className="material-recovery-counts">{reading.total > 0 ? <>已读 <strong>{reading.analyzed}/{reading.total}</strong> 个片段 · 未读 <strong>{reading.remaining}</strong> 个片段 · </> : '片段数待确定 · '}<strong>{reading.unread.length}</strong> 个文件未完成{reading.unparsed > 0 && `（其中 ${reading.unparsed} 个文件尚未解析，片段数待确定）`}</p>
      <div className="material-recovery-files">{reading.unread.map((row, index) => <article key={`${row.file}-${index}`}>
        <div><strong>{row.file}</strong><span>{row.total ? `已读 ${row.analyzed}/${row.total} · 未读 ${row.remaining} 段` : '尚未解析'}</span></div>
        {row.warnings.length ? row.warnings.map((warning, i) => <p key={i}>{warning}</p>) : <p>{row.readError ? '当前记录没有保存具体错误详情，请查看上方最近一次失败信息。' : '该片段尚未完成；当前记录未报告错误。'}</p>}
      </article>)}</div>
      {state === '保存待恢复' ? <p className="material-recovery-advice">当前显示已提交的覆盖记录。请先恢复本机保存，暂不补读或重新发送请求。</p> : state === '请求待核对' ? <p className="material-recovery-advice">保留成功片段。超时不代表服务商没有完成，请先核对原请求结果再决定是否重试。</p> : reading.timeout ? <p className="material-recovery-advice">已确认的分析内容会复用。核对超时请求后，只恢复缺失片段，无需重新读取全部资料。</p> : <p className="material-recovery-advice">已完成的分析会复用；仅补读失败片段及尚未解析的文件，随后继续当前流程。</p>}
      {state === '正在暂停' ? <p role="status">已请求暂停新增调用，正在等待当前请求结束并保存结果。完成后可补读，不会在此自动恢复。</p> : state === '执行中' || state === '正在恢复' ? <p role="status">正在处理未完成部分；下方保留最近一次保存的失败原因，成功后更新覆盖记录。</p> : state === '已暂停' ? <p role="status">任务已暂停，已读进度保留。点击“补读未完成资料”继续。</p> : null}
    </>}
    {run.evidencePackage && <p className="material-recovery-saved">已保存 <strong>{run.evidencePackage.records}</strong> 条来源 / <strong>{run.evidencePackage.packets}</strong> 个证据包，可在恢复时复用。</p>}
  </section>;
}
