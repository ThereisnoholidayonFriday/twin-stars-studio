import { hasConversationDelivery } from '../deliveryPresentation';
import UploadBackupBoundary from './UploadBackupBoundary';
import { useState } from "react";
import { runSubscriptions, useRunSubscription } from '../runSubscription';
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
  const { run, error: communicationError } = useRunSubscription(project.skillRunId);
  const setRun = (value: any) => runSubscriptions.publish(project.skillRunId!, value);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function control() {
    if (!run || busy) return;
    const version = runSubscriptions.beginAction(run.id);
    setBusy(true); setError('');
    try { const value = await studioCall(run.status === 'paused' ? 'runs.resume' : 'runs.pause', { id: run.id }); if (version === runSubscriptions.actionVersion(run.id)) setRun(value); }
    catch (e) { if (version === runSubscriptions.actionVersion(run.id)) setError((e as Error).message); }
    finally { setBusy(false); runSubscriptions.invalidate(run.id); }
  }
  const navigation = !project.workflowDemo && run && <nav aria-label="当前项目任务导航"><button onClick={() => window.dispatchEvent(new CustomEvent('studio:coordinator-open', { detail: { projectId: project.id } }))}>当前任务</button>{hasConversationDelivery(run) && <button onClick={() => window.dispatchEvent(new CustomEvent('studio:coordinator-open', { detail: { projectId: project.id, target: 'delivery' } }))}>图片与交付</button>}</nav>;
  const backupBoundary = <UploadBackupBoundary projectId={project.id} documents={project.documents}/>;
  const content = (
    <div className="project-run-header">
      <strong>项目</strong>
      <span role="status">{project.workflowDemo ? `演示 · ${demoSteps[project.workflowDemo.step]}` : run?.label || "准备资料，在对话中提交任务"}</span>
      {run && ["running", "queued", "paused"].includes(run.status) && (
        <button
          disabled={busy || run.status === 'paused' && run.workerActive}
          onClick={() => void control()}
        >
          {run.status === "paused" ? "恢复" : "暂停"}
        </button>
      )}
      {navigation}{backupBoundary}
      {children}
      {error && <span role="alert">{error}</span>}
      {communicationError && <span role="alert">进度连接异常：{communicationError}</span>}
    </div>
  );
  return compact ? <div className="browser-project-status">
    {navigation}{backupBoundary}
    <button aria-label="上传或关联资料" title="上传 / 关联" onClick={onUpload}><FolderOpen size={19}/></button>
    {run && ['running', 'queued', 'paused'].includes(run.status) && <button disabled={busy || run.status === 'paused' && run.workerActive} aria-label={run.status === 'paused' ? '恢复项目任务' : '暂停项目任务'} title={run.label} onClick={() => void control()}>{run.status === 'paused' ? <Play size={17}/> : <Pause size={17}/>}</button>}
    {error && <span role="alert">{error}</span>}
    {communicationError && <span role="alert">进度连接异常：{communicationError}</span>}
  </div> : content;
}
