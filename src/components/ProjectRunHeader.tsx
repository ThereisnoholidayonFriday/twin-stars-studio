import { useEffect, useState } from "react";
import { studioCall } from "../studioServices";
import type { Project } from "../types";
import { demoSteps } from '../projectFlowDemo';
import { FolderOpen, Pause, Play } from 'lucide-react';
export default function ProjectRunHeader({
  project,
  children,
  compact = false,
  onUpload,
}: {
  project: Project;
  children?: React.ReactNode;
  compact?: boolean;
  onUpload?: () => void;
}) {
  const [run, setRun] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true,
      pending = false;
    setRun(undefined);
    const refresh = async () => {
      if (pending || !project.skillRunId) return;
      pending = true;
      try {
        const value = await studioCall("runs.get", { id: project.skillRunId });
        if (alive) setRun(value);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        pending = false;
      }
    };
    void refresh();
    const stop = window.studioDesktop?.services?.onEvent((e) => {
      if (e.id === project.skillRunId) void refresh();
    });
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      alive = false;
      stop?.();
      clearInterval(timer);
    };
  }, [project.id, project.skillRunId]);
  const content = (
    <div className="project-run-header">
      <strong>项目</strong>
      <span role="status">{project.workflowDemo ? `演示 · ${demoSteps[project.workflowDemo.step]}` : run?.label || "准备资料，在对话中提交任务"}</span>
      {run && ["running", "queued", "paused"].includes(run.status) && (
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setRun(
                await studioCall(
                  run.status === "paused" ? "runs.resume" : "runs.pause",
                  { id: run.id },
                ),
              );
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {run.status === "paused" ? "恢复" : "暂停"}
        </button>
      )}
      {children}
      {error && <span role="alert">{error}</span>}
    </div>
  );
  return compact ? <div className="browser-project-status">
    <button aria-label="上传或关联资料" title="上传 / 关联" onClick={onUpload}><FolderOpen size={19}/></button>
    {run && ['running', 'queued', 'paused'].includes(run.status) && <button disabled={busy} aria-label={run.status === 'paused' ? '恢复项目任务' : '暂停项目任务'} title={run.label} onClick={async () => {
      setBusy(true);
      try { setRun(await studioCall(run.status === 'paused' ? 'runs.resume' : 'runs.pause', { id: run.id })); }
      catch (e) { setError((e as Error).message); }
      finally { setBusy(false); }
    }}>{run.status === 'paused' ? <Play size={17}/> : <Pause size={17}/>}</button>}
    {error && <span role="alert">{error}</span>}
  </div> : content;
}
