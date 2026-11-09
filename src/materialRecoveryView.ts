export type ReadingCoverageRow = { file: string; total?: number; analyzed?: number; readError?: boolean | string; warnings?: string[] };
const count = (value?: number) => Number.isFinite(value) ? Math.max(0, Math.floor(value!)) : 0;
export function materialRecoveryView(coverage: ReadingCoverageRow[] = []) {
  const rows = coverage.map(row => {
    const total = count(row.total), analyzed = Math.min(total, count(row.analyzed));
    const warnings = [...new Set([...(Array.isArray(row.warnings) ? row.warnings.filter(message => typeof message === 'string' && message.trim()) : []), ...(typeof row.readError === 'string' && row.readError.trim() ? [row.readError] : [])])];
    return { ...row, total, analyzed, remaining: total - analyzed, warnings, unread: !!row.readError || analyzed < total || warnings.some(message => /无法扫描|无法解码|解析失败/.test(message)) };
  });
  const unread = rows.filter(row => row.unread);
  return {
    unread, total: rows.reduce((sum, row) => sum + row.total, 0), analyzed: rows.reduce((sum, row) => sum + row.analyzed, 0),
    remaining: rows.reduce((sum, row) => sum + row.remaining, 0), unparsed: unread.filter(row => !row.total).length,
    timeout: unread.some(row => row.warnings.some(message => /\b524\b|timeout|timed?\s*out|超时/i.test(message))),
  };
}

export function readingExecutionState(run: { status?: string; workerActive?: boolean }, pendingAction = '') {
  if (pendingAction === 'runs.pause' || run.status === 'paused' && run.workerActive) return '正在暂停';
  if (pendingAction === 'runs.resume') return '正在恢复';
  if (run.status === 'running') return run.workerActive ? '执行中' : '等待后台恢复';
  if (run.status === 'queued') return '排队中';
  if (run.status === 'paused') return '已暂停';
  if (run.status === 'blocked') return '等你补读';
  return '已保存';
}
