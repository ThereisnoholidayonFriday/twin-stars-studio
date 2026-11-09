import { useEffect, useState } from 'react';
import { studioCall } from '../studioServices';

type Usage = { knownCosts?: Record<string, number>; missingCost?: number; total: number; active: number; uncertain: number; images: number; queries: number; tokens: number; missingUsage: number; issues: string[]; rows: { callId: string; action: string; model: string; role: string; status: string; startedAt: string; durationMs?: number; usage: { totalTokens?: number } | null }[] };
const actions: Record<string, string> = { chat: '分析 / 看图', image: '生成图片', query: '查询原请求', connection: '检查连接' };
const states: Record<string, string> = { requesting: '请求中', completed: '已返回', uncertain: '待核对' };
export default function RunUsage({ runId }: { runId: string }) {
  const [open, setOpen] = useState(false), [usage, setUsage] = useState<Usage>(), [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const refresh = () => { void studioCall<Usage>('runs.usage', { id: runId }).then(value => { if (alive) { setUsage(value); setError(''); } }).catch(cause => { if (alive) setError((cause as Error).message); }); };
    refresh(); const timer = window.setInterval(refresh, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [runId, open]);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>调用与用量</summary>
    <p>按实际外部请求记录，恢复查询单独计数。当前预算限制生成次数，不提供金额封顶。金额以服务商账单为准；未返回费用的调用金额未知，不能按零费用估算剩余额度。</p>
    {error && <p role="alert">{error}</p>}
    {usage && <><p>{usage.total} 次调用 · {usage.images} 次图片请求 · {usage.queries} 次恢复查询 · {usage.active} 次请求中 · {usage.uncertain} 次待核对</p>
      <p>已返回总 Token：{usage.tokens.toLocaleString()}；{usage.missingUsage} 次调用未提供用量。{usage.issues.length > 0 && `${usage.issues.length} 条台账无法读取。`}</p>
      <p>服务商明确返回费用：{Object.entries(usage.knownCosts || {}).map(([currency, amount]) => `${amount} ${currency}`).join("；") || "暂无"}；{usage.missingCost ?? "—"} 次调用费用未知。</p>
      <div className="skill-table-wrap"><table className="skill-table"><thead><tr><th>时间</th><th>用途</th><th>模型</th><th>状态</th><th>耗时</th></tr></thead><tbody>{usage.rows.map(row => <tr key={row.callId}><td>{new Date(row.startedAt).toLocaleString()}</td><td>{actions[row.action] || row.action}</td><td>{row.model}</td><td>{states[row.status] || row.status}</td><td>{row.durationMs === undefined ? '—' : `${(row.durationMs / 1000).toFixed(1)} 秒`}</td></tr>)}</tbody></table></div>
      {usage.total > 100 && <small>显示最近 100 次，汇总包含全部调用。</small>}
    </>}
  </details>;
}
