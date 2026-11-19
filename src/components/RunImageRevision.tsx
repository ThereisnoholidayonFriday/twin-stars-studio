import { useRef, useState } from 'react';
export type ImageRevision = { assetIds: string[]; request: string; expectedRevision: { assetId: string; attemptId: string; sha256: string; budgetVersion: string } };
export type SubmitImageRevision = (value: ImageRevision) => Promise<boolean>;

export default function RunImageRevision({ run, asset, disabled, onSubmit }: { run: any; asset: any; disabled: boolean; onSubmit: SubmitImageRevision }) {
  const [open, setOpen] = useState(false), [request, setRequest] = useState(''), [accepted, setAccepted] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submitting = useRef(false), openingBudget = useRef(run.budgetVersion);
  const stale = open && openingBudget.current !== run.budgetVersion;
  const unavailable = disabled || !!run.inFlight || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown' || !asset.inScope || !asset.attemptId || !asset.sha256 || !run.budgetVersion || !(asset.remaining > 0);
  async function submit() {
    if (unavailable || stale || submitting.current || !accepted || !request.trim()) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const ok = await onSubmit({ assetIds: [asset.assetId], request: request.trim(), expectedRevision: { assetId: asset.assetId, attemptId: asset.attemptId, sha256: asset.sha256, budgetVersion: run.budgetVersion } });
      if (ok) { setOpen(false); setRequest(''); setAccepted(false); }
      else setError('未提交成功，修改要求已保留。请查看当前任务提示后重试。');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '提交失败，修改要求已保留。'); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <div className="run-image-revision">
    <button className="button secondary" disabled={unavailable || busy} onClick={() => { openingBudget.current = run.budgetVersion; setAccepted(false); setOpen(!open); }}>修改这张图 · {asset.assetId}</button>
    {asset.remaining === 0 && <small>本图额度已用完，请先在追加额度卡中明确授权。</small>}
    {open && <section aria-label={`修改图片 ${asset.assetId}`}>
      <strong>仅修订 {asset.assetId}</strong>{stale && <p role="alert">额度记录已更新。修改要求已保留，请关闭并重新打开本图修订后确认。</p>}<small>当前版本：{asset.attemptId}</small>
      <p>修改本图的设计表达，不更改产品事实、准确文案、尺寸或其他图片。若要改这些要求，请更新项目资料或方案。</p>
      <p>已有结果和使用记录保留；提交后会启动修订分析及本图后续生成，使用现有额度，不自动追加。当前本图剩余 {asset.remaining} 次生成额度；分析及图像费用以服务商账单为准。</p>
      <p>新版本需重新检查，原交付包可能过期；请在完成后重新导出交付。</p>
      <textarea aria-label={`图片 ${asset.assetId} 的修改要求`} maxLength={6000} value={request} disabled={busy} onChange={event => { setRequest(event.target.value); setAccepted(false); }} placeholder="说明要改变什么，以及必须保留什么" />
      <label><input type="checkbox" checked={accepted} disabled={busy || unavailable || stale} onChange={event => setAccepted(event.target.checked)}/>确认只修改这张图，并使用现有额度执行</label>
      <button className="button primary" disabled={unavailable || stale || busy || !accepted || !request.trim()} onClick={() => void submit()}>{busy ? '正在提交修订…' : '提交单图修订'}</button>
      <button className="button secondary" disabled={busy} onClick={() => { setOpen(false); setAccepted(false); }}>取消</button>
      {error && <p role="alert">{error}</p>}
    </section>}
  </div>;
}
