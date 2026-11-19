import { useEffect, useRef, useState } from 'react';
import type { ModelConfig, Project } from '../types';
import { studioCall } from '../studioServices';

type Check = { id: string; label: string; status: 'passed' | 'failed' | 'configured' | 'missing' | 'pending'; detail: string };
type Report = { checkedAt: string; skillVersion: string; localPassed: boolean; stale?: boolean; checks: Check[]; project: Check[] };
const labels = { passed: '本地通过', failed: '需处理', configured: '配置已就绪', missing: '待配置', pending: '待实际验证' };

export default function RuntimeDiagnostics({ project, models }: { project: Project; models: ModelConfig[] }) {
  const [report, setReport] = useState<Report | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [recoveryIssues, setRecoveryIssues] = useState(0);
  const [runtime, setRuntime] = useState<{ mode: string; state: string; pid?: number; taskRecovery?: { issues?: unknown[]; reportWriteFailed?: boolean } }>();
  // Configuration only: no product files, user prompts or image bytes.
  const input = { project: { participantModelIds: project.participantModelIds, activeChatModelId: project.activeChatModelId, generationModelId: project.generationModelId, coordinator: project.coordinator }, models: models.map(({ id, name, category, status, modelId, baseUrl, capabilities }) => ({ id, name, category, status, modelId, baseUrl, capabilities })) };
  const inputKey = JSON.stringify(input);
  const latestInput = useRef(inputKey); latestInput.current = inputKey;
  useEffect(() => {
    let alive = true;
    setReport(null); setError('');
    void studioCall<Report | null>('diagnostics.latest', input).then(value => { if (alive) setReport(value); }).catch(() => {});
    void studioCall<{ issues: unknown[] } | null>('diagnostics.recovery').then(value => { if (alive) setRecoveryIssues(value?.issues.length || 0); }).catch(() => {});
    const refresh = () => { void studioCall<{ mode: string; state: string; pid?: number; taskRecovery?: { issues?: unknown[]; reportWriteFailed?: boolean } }>('runtime.status').then(value => { if (alive) setRuntime(value); }).catch(() => {}); };
    refresh(); const timer = window.setInterval(refresh, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [inputKey]);
  async function check() {
    const requestedInput = inputKey;
    setBusy(true); setError('');
    try { const value = await studioCall<Report>('diagnostics.check', input); if (latestInput.current === requestedInput) setReport(value); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <details className="runtime-diagnostics">
    <summary>运行环境自检{report ? report.localPassed && !report.stale ? ' · 本地检查通过' : ' · 有待处理项' : ''}</summary>
    <p>检查当前安装环境的技能、文档读取、OCR 和模型配置。使用本地测试素材，不调用付费模型。</p>
    {runtime && <p>执行服务：{runtime.mode === 'process' ? '独立进程' : '进程内测试模式'} · {({ running: '就绪', idle: '待命', starting: '启动中', exited: '已退出，继续任务时重新连接', unresponsive: '暂未响应，请保留当前任务', closed: '已关闭' } as Record<string, string>)[runtime.state] || runtime.state}</p>}
    <button className="button secondary" disabled={busy || !window.studioDesktop?.services} onClick={() => void check()}>{busy ? '正在检查本地能力…' : '运行本地自检'}</button>
    {error && <p role="alert">{error}</p>}
    {recoveryIssues > 0 && <p role="alert">启动恢复发现 {recoveryIssues} 个未能恢复的任务或运行记录，其他有效任务仍可使用。请保留项目文件并检查本地恢复诊断报告。</p>}
    {runtime?.taskRecovery?.reportWriteFailed && <p role="alert">任务恢复诊断报告未能保存。已发现 {runtime.taskRecovery.issues?.length || 0} 个恢复问题；原任务文件未删除，也未重新发送模型请求。请检查磁盘空间和写入权限并保留资料。</p>}
    {report && <>
      <small>{new Date(report.checkedAt).toLocaleString()} · {report.skillVersion}{report.stale && ' · 版本已变化，请重新检查'}</small>
      <ul>{[...report.checks, ...report.project].map(check => <li key={check.id} data-status={check.status}><strong>{check.label}<span>{labels[check.status]}</span></strong><p>{check.detail}</p></li>)}</ul>
    </>}
  </details>;
}

