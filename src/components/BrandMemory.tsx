import { useEffect, useState } from 'react';
import type { Project } from '../types';
import { studioCall } from '../studioServices';
type Record = { record_id: string; content: string; applicability: string; kind: string; source: { quote?: string; reference: string }; created_at: string };
export default function BrandMemory({ project }: { project: Project }) {
  const [records, setRecords] = useState<Record[]>([]), [content, setContent] = useState(''), [applicability, setApplicability] = useState(''), [kind, setKind] = useState('preference');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [changed, setChanged] = useState(false);
  // Send only identity; no project files or generated images are needed here.
  const identity = { id: project.id, brandProfileId: project.brandProfileId };
  useEffect(() => {
    let alive = true; setRecords([]);
    if (project.brandProfileId && window.studioDesktop?.services) void studioCall<Record[]>('memory.query', { project: identity }).then(rows => { if (alive) setRecords(rows); }).catch(cause => { if (alive) setError((cause as Error).message); });
    return () => { alive = false; };
  }, [project.id, project.brandProfileId]);
  async function update(action: string, input: object) {
    setBusy(true); setError('');
    try {
      await studioCall(action, { project: identity, ...input });
      setRecords(await studioCall<Record[]>('memory.query', { project: identity }));
      setChanged(true); if (action === 'memory.record') { setContent(''); setApplicability(''); }
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <section>
    <h3>品牌反馈 · 跨项目复用</h3>
    <p>仅用于关联同一品牌的项目，并按适用条件参考。当前任务要求优先，反馈不会替代图片确认或预算授权。</p>
    {!project.brandProfileId ? <p>先在品牌库中关联品牌，即可保存品牌反馈。</p> : <>
      {records.map(record => <article className="project-memory-entry" key={record.record_id}><p>{record.kind === 'rejection' ? '避免：' : '偏好：'}{record.content}</p><small>适用条件：{record.applicability} · 用户明确保存 · {new Date(record.created_at).toLocaleString()}</small><button type="button" disabled={busy} onClick={() => void update('memory.invalidate', { recordId: record.record_id, reason: '用户在品牌反馈面板明确停用这条反馈' })}>停用此反馈</button></article>)}
      <label className="field">反馈类型<select value={kind} onChange={event => setKind(event.target.value)}><option value="preference">希望沿用</option><option value="rejection">希望避免</option></select></label>
      <label className="field">具体反馈<textarea value={content} maxLength={1200} onChange={event => setContent(event.target.value)} placeholder="例如：产品主图保留自然木纹，不提高饱和度" /></label>
      <label className="field">适用条件<input value={applicability} maxLength={500} onChange={event => setApplicability(event.target.value)} placeholder="例如：本品牌原木系列的电商主图" /></label>
      <button type="button" className="button secondary" disabled={busy || !content.trim() || !applicability.trim() || !window.studioDesktop?.services} onClick={() => void update('memory.record', { content, applicability, kind })}>{busy ? '正在保存…' : '立即保存品牌反馈'}</button>
      {changed && <p role="status">品牌反馈已立即更新。新任务读取时生效；已有任务请暂停后点击“重新读取更新资料与配置”。关闭项目上下文时不使用这些反馈。</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
