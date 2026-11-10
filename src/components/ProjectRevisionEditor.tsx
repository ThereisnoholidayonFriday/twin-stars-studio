import { useEffect, useRef, useState, type ReactNode } from 'react';
import './CoordinatorQuestions.css';

export default function ProjectRevisionEditor({ title, description, submitLabel, disabled, children, onSubmit, onClose }: {
  title: string; description: string; submitLabel: string; disabled?: boolean; children?: ReactNode;
  onSubmit: (request: string) => Promise<boolean> | boolean; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), pending = useRef(false);
  const [request, setRequest] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { const previous = document.activeElement as HTMLElement; dialog.current?.showModal(); return () => { dialog.current?.close(); previous?.focus(); }; }, []);
  return <dialog ref={dialog} className="project-revision-dialog" aria-label={title} onCancel={event => { event.preventDefault(); if (!pending.current) onClose(); }}>
    <form onSubmit={async event => {
      event.preventDefault(); if (pending.current || disabled || !request.trim()) return;
      pending.current = true; setBusy(true); setError('');
      try { if (await onSubmit(request.trim())) onClose(); }
      catch (cause) { setError((cause as Error).message); }
      finally { pending.current = false; setBusy(false); }
    }}><h3>{title}</h3><p>{description}</p><label>修改要求<textarea autoFocus aria-label="修改要求" value={request} onChange={e => setRequest(e.target.value)} maxLength={4000} disabled={busy || disabled} placeholder="例如：主体更突出、增加留白；保留产品结构、准确文案和尺寸。"/></label>{children}
      {error && <p role="alert">{error}</p>}<div className="skill-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="button primary" disabled={busy || disabled || !request.trim()}>{busy ? '正在提交…' : submitLabel}</button></div>
    </form>
  </dialog>;
}
