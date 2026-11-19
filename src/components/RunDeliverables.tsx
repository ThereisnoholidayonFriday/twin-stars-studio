import { deliveryPresentation } from '../deliveryPresentation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { studioCall } from '../studioServices';
import { saveOriginalImage } from '../imageDownloads';
import './RunDeliverables.css';
import RunImageRevision, { type SubmitImageRevision } from './RunImageRevision';

const labels: Record<string, string> = {
  in_flight: '原请求待返回', budget_exhausted: '额度已用完', revision_pending: '待修订',
  passed: '独立终检通过', sample_passed: '样图自检通过', needs_repair: '需要返修',
  awaiting_review: '待审核', pending: '待制作', not_selected: '未选入当前范围', awaiting_approval: '待方案确认', needs_probe: '规格待实测',
};
const deliveryLabels: Record<string, string> = { complete: '完整交付', partial: '部分交付', delivered_unreviewed: '未审核交付' };

function RunGalleryImage({ run, asset, disabled, onReviseImage }: { run: any; asset: any; disabled: boolean; onReviseImage?: SubmitImageRevision }) {
  const [url, setUrl] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; setUrl(''); setError('');
    void studioCall('runs.image', { id: run.id, assetId: asset.assetId, attemptId: asset.attemptId }).then(value => { if (active) setUrl(value); }).catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [run.id, asset.assetId, asset.attemptId, retry]);
  const downloadReady = run.deliveryInfo && !run.deliveryInfo.stale && run.deliveryInfo.assetIds?.includes(asset.assetId);
  return <article><div className="run-gallery-image">{url ? <img src={url} alt={`${asset.assetId} 当前图片`}/> : <p>{error || '正在读取图片…'}</p>}</div>
    <strong>{asset.assetId}</strong><small>{asset.width} × {asset.height} · {labels[asset.status] || asset.status}</small>
    <RunImagePreview runId={run.id} asset={asset}/>
    {onReviseImage && <RunImageRevision key={JSON.stringify([run.id, asset.assetId, asset.attemptId, asset.sha256])} run={run} asset={asset} disabled={disabled} onSubmit={onReviseImage}/>}
    <button className="button secondary" disabled={disabled || saving || !downloadReady} onClick={async () => {
      setSaving(true); setError('');
      try { const file = await studioCall('runs.download-image', { id: run.id, assetId: asset.assetId, version: run.deliveryInfo.version }); await saveOriginalImage(file.source, file.name); }
      catch (cause) { setError((cause as Error).message); } finally { setSaving(false); }
    }}>{saving ? '核对并下载…' : '下载当前图片'}</button>
    {!downloadReady && <small>纳入有效交付清单后可下载</small>}{error && <p role="alert">{error}<button className="button secondary" onClick={() => setRetry(n => n + 1)}>重新读取</button></p>}
  </article>;
}

export function RunImagePreview({ runId, asset }: { runId: string; asset: any }) {
  const [url, setUrl] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [zoom, setZoom] = useState(false), [size, setSize] = useState('');
  // Every identity change, dismissal and unmount invalidates in-flight reads.
  // Layout cleanup prevents a stale image from flashing under a newer label.
  const requestVersion = useRef(0);
  function closePreview() {
    requestVersion.current += 1;
    setUrl(''); setError(''); setBusy(false); setZoom(false); setSize('');
  }
  useLayoutEffect(() => {
    closePreview();
    return () => { requestVersion.current += 1; };
  }, [runId, asset.assetId, asset.attemptId]);
  useEffect(() => {
    if (!url && !busy) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') closePreview(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [url, busy]);
  return <><button className="run-preview-button" disabled={busy} onClick={async () => {
    const version = ++requestVersion.current;
    setBusy(true); setError(''); setZoom(false); setSize('');
    try {
      const image = await studioCall('runs.image', { id: runId, assetId: asset.assetId, attemptId: asset.attemptId });
      if (version === requestVersion.current) setUrl(image);
    } catch (cause) {
      if (version === requestVersion.current) setError((cause as Error).message);
    } finally {
      if (version === requestVersion.current) setBusy(false);
    }
  }}>{busy ? '读取原图…' : `查看 ${asset.assetId} 原图`}</button>
    {error && <small role="alert">{error}</small>}
    {url && <div className="run-image-backdrop" role="dialog" aria-modal="true" aria-label={`${asset.assetId} 当前原图`} onClick={closePreview}>
      <section onClick={event => event.stopPropagation()}><header><b>{asset.assetId} · 目标 {asset.width} × {asset.height}{size && ` · 实图 ${size}`}</b><button autoFocus onClick={() => setZoom(!zoom)}>{zoom ? '适应窗口' : '100% 尺寸'}</button><button onClick={closePreview}>关闭原图</button></header><div className="run-image-scroll"><img className={zoom ? 'actual-size' : ''} src={url} alt={`${asset.assetId} 当前真实版本`} onLoad={event => setSize(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)} /></div><small>{asset.reviewed ? '当前版本已通过独立终检；套图交付状态以交付清单为准。' : '样图自检用于方向选择；成品还需独立终检。'}</small></section>
    </div>}
  </>;
}

export default function RunDeliverables({ run, busy, onPartial, onProbe, onRevise, onReviseImage, compact = false }: { run: any; busy: boolean; onPartial: () => void; onReviseImage?: SubmitImageRevision; onProbe?: (asset: any) => void; onRevise?: (assetIds: string[], request: string) => Promise<boolean>; compact?: boolean }) {
  const [saving, setSaving] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]), [revision, setRevision] = useState('');
  useEffect(() => { setMessage(''); setError(''); }, [run?.id, run?.deliveryInfo?.version]);
  if (!run?.assetTasks?.length) return null;
  const delivery = run.deliveryInfo;
  const presentation = deliveryPresentation(delivery);
  const active = ['running', 'queued'].includes(run.status) || run.workerActive;
  async function act(action: string) {
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await studioCall(action, { id: run.id, version: delivery.version });
      if (result.directory) setMessage(`已保存 ${result.assetCount} 张：${result.directory}`);
    } catch (cause) { setError((cause as Error).message); } finally { setSaving(false); }
  }
  return <section data-run-delivery={run.id} tabIndex={-1} className="run-deliverables" aria-label="逐图制作与交付">
    <h3>{compact ? '当前图片与交付' : '制作清单与交付'}</h3>{!compact && <p>每张图片关联需求、文案、提示词、当前版本和审核。样图、失败与返修共用额度。</p>}
    <div className="run-delivery-gallery">{run.assetTasks.filter((asset: any) => asset.inScope && asset.attemptId).map((asset: any) => <RunGalleryImage key={asset.assetId} run={run} asset={asset} disabled={busy || active} onReviseImage={onReviseImage}/>)}</div>
    {onRevise && <div className="coordinator-scoped-revision"><strong>局部返修 · 已选 {selected.length} 张</strong><textarea aria-label="局部返修要求" value={revision} onChange={event => setRevision(event.target.value)} placeholder="说明需要修改的内容和必须保留的部分" maxLength={6000}/><button className="button secondary" disabled={busy || active || !selected.length || !revision.trim() || run.storage?.state === 'failed'} onClick={() => void onRevise(selected, revision.trim()).then(ok => { if (ok) { setRevision(''); setSelected([]); } })}>仅修订选中图片</button></div>}
    {compact && run.assetTasks.filter((asset:any)=>asset.inScope && asset.needsProbe && !asset.reviewed).map((asset:any)=><details key={asset.assetId}><summary>{asset.assetId} · 输出规格需要验证</summary><p>按 {asset.width} × {asset.height} 试做，为本图追加 1 次调用额度；成功后可复用为成品。</p><button className="button secondary" disabled={busy || active || !onProbe} onClick={()=>onProbe?.(asset)}>授权本图试做并追加 1 次</button></details>)}
    {!compact && <div className="skill-table-wrap"><table className="skill-table"><thead><tr><th>图片 / 尺寸</th><th>当前结果</th><th>已用 / 上限</th><th>问题与版本</th></tr></thead><tbody>
      {run.assetTasks.map((asset: any) => <tr key={asset.assetId}><td>{onRevise && asset.inScope && <input type="checkbox" aria-label={`选择返修 ${asset.assetId}`} checked={selected.includes(asset.assetId)} disabled={busy || active} onChange={event => setSelected(ids => event.target.checked ? [...ids, asset.assetId] : ids.filter(id => id !== asset.assetId))}/>}<b>{asset.assetId}</b><small>{asset.width} × {asset.height} · {asset.deliverable ? '独立成品' : '风格预览'}</small></td><td>{labels[asset.status] || asset.status}{!asset.inScope && asset.status !== 'not_selected' && <small>不在当前制作范围</small>}</td><td>{asset.used} / {asset.ceiling}<small>当前可用 {asset.remaining} 次</small></td><td>
        <details><summary>需求、文案、提示词与审核</summary><h4>关联需求</h4>{asset.details?.requirements?.length ? asset.details.requirements.map((item: any, index: number) => <p key={item.requirement_id || index}>{item.requirement_id} · {item.text}</p>) : <p>尚无关联记录</p>}<h4>准确文案</h4>{asset.details?.copies?.length ? asset.details.copies.map((item: any, index: number) => <p key={item.copy_id || index}>{item.copy_id} · {item.text}</p>) : <p>尚无关联文案</p>}<h4>完整提示词</h4><pre>{asset.details?.prompt?.text || '尚未编译提示词'}</pre><h4>审核记录</h4>{asset.details?.review ? <><p>{asset.details.review.current ? asset.details.review.independent ? '对应当前版本 · 独立审核' : '对应当前版本' : '历史记录 · 不代表当前版本通过'}</p><pre>{JSON.stringify(asset.details.review.record, null, 2)}</pre></> : <p>尚无审核记录</p>}</details>
        {asset.issues.length > 0 && <details><summary>{asset.issues.length} 项待处理</summary><ul>{asset.issues.map((issue: any, index: number) => <li key={index}>{typeof issue === 'string' ? issue : JSON.stringify(issue)}</li>)}</ul></details>}
        {asset.history.length > 0 && <details><summary>{asset.history.length} 次记录</summary>{asset.history.map((item: any) => <p key={item.attemptId}>第 {item.ordinal} 次 · {item.status}{item.selected ? ' · 当前版本' : ''}<small>{item.attemptId}</small></p>)}</details>}
        {asset.attemptId && <RunImagePreview runId={run.id} asset={asset} />}
        {asset.needsProbe && !asset.reviewed && onProbe && <details><summary>验证这张图的输出规格</summary><p>使用当前 {asset.width} × {asset.height} 成品任务试做。确认会为本图追加授权 1 次，已有次数保留；实际输出仍须检查尺寸与质量。成功后可复用为成品。</p><button className="button secondary" disabled={busy || active} onClick={() => onProbe(asset)}>为 {asset.assetId} 授权试做并追加 1 次</button></details>}
      </td></tr>)}
    </tbody></table></div>}
    <div className="run-delivery-summary">
      <b>{presentation.title}</b><p>{presentation.description}</p><p>这里导出的是本次成品交付清单，不是项目完整备份，也不保证包含未登记或待恢复的上传原件。</p>
      {delivery && <><p>{delivery.assetIds?.length || 0} 张图片 · {delivery.fileCount || 0} 个文件{delivery.contents?.length ? `，包含${delivery.contents.join('、')}。` : '。'}</p>{delivery.status === 'partial' && <p>单图已通过；本包不代表整套审核完成。</p>}{delivery.status === 'delivered_unreviewed' && <p>按明确要求跳过终检，图片质量尚未认证。</p>}
        {delivery.unfinished?.length > 0 && <details open><summary>尚未完成 {delivery.unfinished.length} 张</summary>{delivery.unfinished.map((item: any) => <p key={item.asset_id}>{item.asset_id}：{item.reason}</p>)}</details>}
        {delivery.stale && <p role="alert">交付包需重新生成：{(delivery.issues || []).join('；')}</p>}
        <div className="skill-actions"><button className="button primary" disabled={busy || saving || active || delivery.stale} onClick={() => void act('runs.export')}>{saving ? '核对并保存…' : '保存本次清单中的图片与交付文件'}</button><button className="button secondary" disabled={busy || saving || active || delivery.stale} onClick={() => void act('runs.open-delivery')}>打开交付文件夹</button></div>
      </>}
      {run.coordinator?.reviewedAssets > 0 && run.status !== 'complete' && <button className="button secondary" disabled={busy || saving || active} onClick={onPartial}>生成当前合格图片的交付包</button>}
      {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    </div>
  </section>;
}
