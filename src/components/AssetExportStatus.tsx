import { useEffect, useRef, useState } from 'react';
import type { StudioState } from '../types';
import { exportAssets, unfinishedExportItems, type AssetExportReport, type ExportMaterial } from '../assetExports';
import { downloadFile } from '../utils';
import './AssetExportStatus.css';

export function useAssetExport(state: StudioState, onNotify?: (message: string) => void) {
  const [exporting, setExporting] = useState(false), [progress, setProgress] = useState('');
  const [report, setReport] = useState<AssetExportReport>();
  const controller = useRef<AbortController | null>(null), alive = useRef(true);
  const last = useRef<{ items: ExportMaterial[]; name: string }>({ items: [], name: 'Twin-Stars-资产' });
  useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);
  async function start(items: ExportMaterial[], name = 'Twin-Stars-资产', archive = false) {
    if (controller.current || !items.length) return;
    const current = new AbortController(); controller.current = current;
    last.current = { items, name }; setExporting(true); setReport(undefined); setProgress(`准备导出 ${items.length} 项`);
    try {
      const result = await exportAssets(state, items, name, { archive, signal: current.signal, onProgress: (done, total, file) => { if (alive.current) setProgress(`${done} / ${total} · ${file}`); } });
      if (alive.current) {
        setReport(result);
        const success = result.items.filter(item => item.status === 'success').length;
        onNotify?.(result.status === 'cancelled' ? '已取消导出，原文件未改动。' : `导出完成：${success} 项成功，${result.items.length - success} 项未完成。`);
      }
    } catch (error) {
      if (alive.current) setReport({ status: current.signal.aborted ? 'cancelled' : 'failed', items: items.map(item => ({ id: item.id, name: item.name, status: current.signal.aborted ? 'cancelled' : 'failed', error: (error as Error).message })) });
    } finally { controller.current = null; if (alive.current) { setExporting(false); setProgress(''); } }
  }
  function retry() {
    const originals = unfinishedExportItems(last.current.items, report);
    void start(originals, `${last.current.name.replace(/-补充导出$/, '')}-补充导出`, true);
  }
  return { exporting, progress, report, start, retry, cancel: () => controller.current?.abort(), clear: () => setReport(undefined) };
}

export default function AssetExportStatus({ task }: { task: ReturnType<typeof useAssetExport> }) {
  if (!task.exporting && !task.report) return null;
  const rows = task.report?.items || [], failures = rows.filter(item => item.status !== 'success');
  return <section className="asset-export-status" aria-label="导出结果">
    {task.exporting ? <div className="asset-export-summary" role="status"><span>正在读取原文件：{task.progress}</span><button type="button" onClick={task.cancel}>取消导出</button></div> : <>
      <div className="asset-export-summary" role="status"><strong>{task.report?.status === 'cancelled' ? '导出已取消' : `导出结果：${rows.length - failures.length} 项成功 · ${failures.length} 项未完成`}</strong><div>{failures.length > 0 && <button type="button" onClick={task.retry}>仅重试未完成项</button>}<button type="button" onClick={() => downloadFile('导出结果清单.json', new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }))}>保存清单</button><button type="button" onClick={task.clear}>收起</button></div></div>
      <details open={failures.length > 0}><summary>查看文件明细</summary><ul>{rows.map((row, index) => <li key={`${row.id}-${index}`} data-status={row.status}><span>{row.name}{row.version !== undefined ? ` · v${row.version}` : ''}</span><span>{row.status === 'success' ? row.path || '原文件已导出' : row.error || '未导出'}</span></li>)}</ul></details>
    </>}
  </section>;
}
