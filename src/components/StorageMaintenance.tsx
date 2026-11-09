import { useState } from 'react';
import { inspectWorkspaceStorage } from '../storage';
export default function StorageMaintenance() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof inspectWorkspaceStorage>>>();
  const [message, setMessage] = useState('');
  async function run(clean: boolean) {
    setBusy(true); setMessage('');
    try {
      // Ensure the current editor snapshot is durable before computing references.
      await new Promise<void>((resolve, reject) => window.dispatchEvent(new CustomEvent('studio:flush-workspace', { detail: { resolve, reject } })));
      const report = await inspectWorkspaceStorage(clean);
      setResult(clean ? undefined : report);
      setMessage(clean ? `已释放 ${(report.unusedBytes / 1024 / 1024).toFixed(1)} MB；当前项目与全部恢复点已保留。` : `可回收 ${(report.unusedBytes / 1024 / 1024).toFixed(1)} MB（${report.unusedCount} 项）。`);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="settings-panel"><h3>本机空间清理</h3><p>仅回收不再被任何项目或恢复点引用的大图片、长文本。原文件资料库和源文件夹不受影响。</p>
    <button className="secondary" disabled={busy} onClick={() => void run(false)}>检查可回收空间</button>{!!result?.unusedCount && <button className="secondary" disabled={busy} onClick={() => void run(true)}>清理未引用数据</button>}<p role="status">{busy ? '正在检查本机数据…' : message}</p></section>;
}
