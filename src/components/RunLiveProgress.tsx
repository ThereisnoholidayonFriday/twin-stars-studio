import { useEffect, useState } from 'react';
import { runLiveProgress } from '../runLiveProgress';

export default function RunLiveProgress({ run, receivedAt }: { run: any; receivedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (run?.status !== 'running') return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run?.id, run?.status]);
  const view = runLiveProgress(run, receivedAt, now);
  if (!view) return null;
  return <div className="project-live-progress" aria-label="实时执行进度">
    {view.phase && <strong>{view.phase}</strong>}
    {view.counts && <p role="status">{view.counts}{view.subparts && ` · ${view.subparts}`}</p>}
    {view.total !== undefined && <progress aria-label="当前文件夹资料片段读取进度" value={view.completed} max={view.total} />}
    {view.controls && <p>以上为资料读取记录；文件读完不代表产品事实、图需和准确文案已通过校验。</p>}
    {view.detail && <p className="project-live-file" title={view.detail}>{view.detail}</p>}
    {view.status && <p className="project-live-state"><span role="status">{view.active && <span className="project-live-spinner" aria-hidden="true" />}{view.status}</span>{view.timing && <span className="project-live-time">{view.timing}</span>}</p>}
  </div>;
}
