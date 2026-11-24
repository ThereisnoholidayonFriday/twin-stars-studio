import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Copy, Download, ImagePlus, MessageSquare, Pause, Plus, RefreshCw, X, Maximize2, Minimize2 } from 'lucide-react';
import { chatImageOptions, chatRatios, chatResolutions } from '../../server/chatImageOptions.mjs';
import { api, download, uploads } from './api';
import { copyText, ReadableText, TaskTiming } from './interaction';
import { Thumb, type Dispatch } from './Workspace';
import type { FileResult, Project } from './types';

type Attachment = { name: string; data: string };
type Draft = { mode: 'text' | 'image'; ratio: string; resolution: string; attachments: Attachment[]; referenceIds: string[] };
const drafts = new Map<string, Draft>();

export function ChatWorkspace({ project, text, onText, submit, act, pending }: {
  project: Project; text: string; onText: (text: string) => void;
  submit: (options: Record<string, unknown>) => Promise<boolean>; act: Dispatch; pending: boolean;
}) {
  const key = `${project.id}:${project.activeSessionId}`;
  const [draft, setDraft] = useState<Draft>(() => drafts.get(key) || { mode: project.chatPreferences?.mode || 'text', ratio: project.chatPreferences?.ratio || '1:1', resolution: project.chatPreferences?.resolution || '2K', attachments: [], referenceIds: [] });
  const change = (value: Partial<Draft>) => setDraft(old => { const next = { ...old, ...value }; drafts.set(key, next); return next; });
  const [expanded, setExpanded] = useState(false), [notice, setNotice] = useState(''), [preview, setPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const upload = useRef<HTMLInputElement>(null), scroll = useRef<HTMLDivElement>(null), follows = useRef(true), dialog = useRef<HTMLDialogElement>(null);
  const session = project.sessions.find(s => s.id === project.activeSessionId);
  const busy = pending || project.busy || uploading;
  const size = chatImageOptions(draft);
  useEffect(() => {
    if (follows.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [session?.messages.length, project.busy]);
  useEffect(() => { if (preview) dialog.current?.showModal(); }, [preview]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(timer);
  }, [notice]);
  const feedback = async (action: () => Promise<unknown>, success = '') => {
    try { await action(); if (success) setNotice(success); } catch (e) { setNotice((e as Error).message); }
  };
  const saveImage = (fileId: string) => feedback(async () => {
    const result = await api.call<FileResult>('file.read', { projectId: project.id, fileId, download: true });
    if (!result.data) throw Error('没有可下载的图片');
    download(result.data, result.file.name.split('/').at(-1) || 'image.png', result.file.mime);
  }, '图片已下载');
  const send = async () => {
    if (busy || !text.trim() || !session) return;
    follows.current = true;
    const accepted = await submit({ chatMode: draft.mode, imageOptions: { ratio: draft.ratio, resolution: draft.resolution }, attachments: draft.attachments, referenceIds: draft.referenceIds });
    if (accepted) change({ attachments: [], referenceIds: [] });
  };
  return <section className="ordinary-chat">
    <header className="ordinary-chat-header"><div><span className="eyebrow">普通对话</span><h1>{project.name}</h1></div>
      <div className="ordinary-chat-status"><TaskTiming project={project} />
        {project.busy ? <button onClick={() => void feedback(() => act('task.pause'))}><Pause size={15} />停止</button> : ['failed', 'paused'].includes(project.run.state) && <button disabled={pending} onClick={() => void feedback(() => act('task.resume'))}><RefreshCw size={15} />查询或继续</button>}
      </div>
    </header>
    <div className="ordinary-chat-scroll" ref={scroll} onScroll={() => { const el = scroll.current!; follows.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100; }}>
      {!session?.messages.length && <div className="ordinary-chat-empty"><MessageSquare size={32} /><h2>从一个想法开始</h2><p>聊聊问题，或者切换到“生成图片”，把描述变成画面。</p><small>无需项目资料，参考图片可以随时添加。</small></div>}
      <div className="conversation-history ordinary-messages">
        {session?.messages.map(m => <article className={`message ${m.role}`} key={m.id}>
          {m.role !== 'user' && <div className="message-label">Twin Stars <time>{new Date(m.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time></div>}
          {!!m.referenceIds?.length && <div className="chat-reference-strip">{m.referenceIds.map(id => <button key={id} onClick={() => setPreview(id)} aria-label="查看参考图"><Thumb projectId={project.id} fileId={id} alt="参考图" /></button>)}</div>}
          {m.role === 'user' ? <div>{m.text}</div> : <ReadableText text={m.text} />}
          {m.imageOptions && <small className="chat-image-meta">{m.imageOptions.ratio} · {m.imageOptions.resolution} · {m.imageOptions.width} × {m.imageOptions.height}</small>}
          {m.imageIds?.map(id => <div className="chat-image-result" key={id}><button className="chat-image-open" aria-label="查看生成图片" onClick={() => setPreview(id)}><Thumb projectId={project.id} fileId={id} onLoad={() => { if (follows.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; }} /></button>
            <div className="chat-image-actions"><button onClick={() => void saveImage(id)}><Download size={14} />下载图片</button><button onClick={() => void feedback(() => copyText(m.prompt || ''), '提示词已复制')}><Copy size={14} />复制提示词</button><button disabled={busy || draft.referenceIds.length + draft.attachments.length >= 6} onClick={() => { change({ mode: 'image', referenceIds: [...new Set([...draft.referenceIds, id])] }); }}><ImagePlus size={14} />用作参考</button>{m.originalImageId && <button onClick={() => void saveImage(m.originalImageId!)}>下载服务商原图</button>}</div>
          </div>)}
          {m.role !== 'user' && !m.imageIds?.length && m.kind !== 'error' && <button className="chat-copy-reply" aria-label="复制回复" onClick={() => void feedback(() => copyText(m.text), '回复已复制')}><Copy size={14} /></button>}
        </article>)}
        {project.busy && <div className="chat-pending" role="status">{project.run.request?.stage === 'rate_limited' ? '正在等待限流解除，可切换默认模型或停止等待。' : project.run.label || '正在处理…'}</div>}
      </div>
    </div>
    <form className={`ordinary-composer ${expanded ? 'expanded' : ''}`} onSubmit={e => { e.preventDefault(); void send(); }}>
      <button type="button" className="chat-expand" aria-label={expanded ? '收起输入框' : '展开输入框'} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
      {!!(draft.attachments.length + draft.referenceIds.length) && <div className="chat-reference-strip draft-references">
        {draft.attachments.map((file, i) => <div key={i}><img src={`data:image/png;base64,${file.data}`} alt={file.name} /><button type="button" aria-label={`移除 ${file.name}`} disabled={busy} onClick={() => change({ attachments: draft.attachments.filter((_, j) => i !== j) })}><X size={12} /></button></div>)}
        {draft.referenceIds.map(id => <div key={id}><Thumb projectId={project.id} fileId={id} alt="参考图" /><button type="button" aria-label="移除参考图" disabled={busy} onClick={() => change({ referenceIds: draft.referenceIds.filter(x => x !== id) })}><X size={12} /></button></div>)}
      </div>}
      <textarea aria-label="普通对话输入" placeholder={draft.mode === 'image' ? '描述你想生成的画面…' : '输入问题，Enter 发送 · Shift+Enter 换行'} value={text} onChange={e => onText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) { e.preventDefault(); void send(); } }} />
      {draft.mode === 'image' && <div className="chat-image-options"><label>比例<select aria-label="图片比例" value={draft.ratio} onChange={e => change({ ratio: e.target.value })}>{chatRatios.map(r => <option key={r}>{r}</option>)}</select></label><label>分辨率<select aria-label="图片分辨率" value={draft.resolution} onChange={e => change({ resolution: e.target.value })}>{chatResolutions.map(r => <option key={r}>{r}</option>)}</select></label><span>{size.width} × {size.height} px · 1 张</span></div>}
      <footer><div className="chat-composer-tools"><button type="button" className="chat-attach" aria-label="添加参考图片" title="添加参考图片" disabled={busy} onClick={() => upload.current?.click()}><Plus size={19} /></button>
        <div className="segmented" aria-label="消息类型"><button type="button" aria-pressed={draft.mode === 'text'} onClick={() => change({ mode: 'text' })}><MessageSquare size={15} />对话</button><button type="button" aria-pressed={draft.mode === 'image'} onClick={() => change({ mode: 'image' })}><ImagePlus size={15} />生成图片</button></div></div>
        <span className="chat-default-model">使用设置中的默认模型</span><button type="submit" className="primary send" disabled={busy || !text.trim() || !session} aria-label={draft.mode === 'image' ? '生成图片' : '发送消息'}><ArrowUp size={20} /></button>
      </footer>
      <input ref={upload} hidden type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={async e => {
        const files = Array.from(e.currentTarget.files || []); e.currentTarget.value = '';
        if (files.length + draft.attachments.length + draft.referenceIds.length > 6 || files.some(f => f.size > 8 * 1024 * 1024)) { setNotice('最多 6 张参考图，单张不超过 8 MB'); return; }
        setUploading(true); try { change({ attachments: [...draft.attachments, ...await uploads(files)] }); } catch { setNotice('图片读取失败，请重新添加'); } finally { setUploading(false); }
      }} />
    </form>
    {notice && <div className="chat-notice" role="status">{notice}</div>}
    {preview && <dialog className="chat-image-dialog" ref={dialog} onCancel={() => setPreview('')}><button aria-label="关闭图片" onClick={() => { dialog.current?.close(); setPreview(''); }}><X size={20} /></button><Thumb projectId={project.id} fileId={preview} /><button onClick={() => void saveImage(preview)}><Download size={15} />下载图片</button></dialog>}
  </section>;
}
