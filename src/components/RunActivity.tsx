import { useEffect, useState } from 'react';

const elapsed = (from: string, now: number) => {
  const seconds = Math.max(0, Math.floor((now - Date.parse(from)) / 1000));
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
};
export default function RunActivity({ run, receivedAt }: { run: any; receivedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  if (!run) return null;
  const activity = run.activity, reading = activity?.reading, model = activity?.model;
  const active = run.status === 'running' && run.workerActive;
  const pending = active && ['queued', 'requesting', 'continuing'].includes(model?.stage);
  const disconnected = receivedAt > 0 && now - receivedAt > 20000;
  return <div className="coordinator-activity" aria-label="实际执行记录">
    <header><strong>{disconnected ? '进度连接未更新' : active ? pending ? model.stage === 'queued' ? '等待模型空闲' : '等待模型返回' : '正在处理' : run.status === 'running' ? '等待后台恢复' : run.status === 'waiting' ? '等待你的确认' : '已保存执行记录'}</strong><small>{run.createdAt && `任务开始于 ${new Date(run.createdAt).toLocaleTimeString('zh-CN')}`}</small></header>
    {active && activity?.label && <p>{activity.label}</p>}
    {reading && <div className="coordinator-reading"><div><span>{reading.folderName} · 已读取 {reading.completed} / {reading.total} 个资料片段</span><small>{reading.completedFiles} / {reading.totalFiles} 个文件已处理</small></div><progress aria-label="资料读取进度" value={reading.completed} max={Math.max(1, reading.total)} /><p>当前文件：{reading.file}{reading.fragments > 1 ? ` · 第 ${reading.fragment} / ${reading.fragments} 段` : ''}</p></div>}
    {model && <p>{model.name} · {pending ? `${model.stage === 'queued' ? '排队' : '请求已发出，等待响应'} ${elapsed(model.requestedAt || model.startedAt, now)}` : model.stage === 'complete' ? '最近一次分析已返回' : model.stage === 'failed' ? '最近一次分析失败' : '最近一次请求尚未确认返回'}</p>}
    <small>已完成 {activity?.completedCalls || 0} 次分析调用{activity?.lastCompletedAt && ` · 最近完成 ${new Date(activity.lastCompletedAt).toLocaleTimeString('zh-CN')}`}</small>
    {pending && now - Date.parse(model.requestedAt || model.startedAt) > 120000 && <p className="coordinator-wait-note">本次等待已超过 2 分钟，尚未收到结果。软件未把等待视作完成，也未重新提交请求。</p>}
    {disconnected && <p className="coordinator-wait-note">超过 20 秒未取得最新后台状态，以上为最后保存的记录。</p>}
    {!activity && <p>旧任务尚未记录逐步进度；恢复执行后会显示当前文件和模型响应。</p>}
  </div>;
}
