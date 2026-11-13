export default function RunExecutionControls({ run, pending = [], preparing = false, perform }: { run: any; pending?: string[]; preparing?: boolean; perform: (action: string) => Promise<boolean> }) {
  if (!run) return null;
  const active = ['running', 'queued'].includes(run.status);
  return <div className="skill-actions" aria-label="执行控制">
    {active && <button className="button secondary" disabled={pending.includes('runs.pause')} onClick={() => void perform('runs.pause')}>{pending.includes('runs.pause') ? '正在暂停新增调用…' : '暂停新增调用'}</button>}
    {(run.workerActive || preparing) && <button className="button secondary" disabled={pending.includes('runs.stop-wait')} onClick={() => void perform('runs.stop-wait')}>{pending.includes('runs.stop-wait') ? '正在中止本地等待…' : '停止新增调用并中止本地等待'}</button>}
    {(run.workerActive || run.status === 'paused') && <small>暂停保留已发出的请求。中止本地等待无法取消服务商生成或费用；未知结果先查询，不自动重发。</small>}
  </div>;
}
