import { useRef, useState } from 'react';
import { ArrowRight, Grid2X2, Paperclip, X } from 'lucide-react';
import { classifyTaskEntry, entryLabels, type EntryIntent } from '../taskEntry';
import './TaskEntry.css';

export default function TaskEntry({ onStart, compact = false, initial = '' }: {
  onStart: (text: string, intent: Exclude<EntryIntent, 'undecided'>, files: File[]) => void | Promise<void>; compact?: boolean; initial?: string;
}) {
  const [text, setText] = useState(initial), [files, setFiles] = useState<File[]>([]), [choice, setChoice] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const attachmentInput = useRef<HTMLInputElement>(null);
  async function start(intent?: Exclude<EntryIntent, 'undecided'>) {
    if (busy) return;
    const route = intent || classifyTaskEntry(text);
    if (route === 'undecided') { setChoice(true); return; }
    setBusy(true); setError('');
    try { await onStart(text.trim(), route, files); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <section className={`task-entry ${compact ? 'compact' : ''}`} aria-label="按目标开始任务">
    {!compact && <div><h2>今天要完成什么？</h2><p>问方案、做一张图，或开始一整套制作。</p></div>}
    <div className="task-entry-input"><textarea aria-label="描述任务目标" value={text} onChange={event => { setText(event.target.value); setChoice(false); }} placeholder="例如：用这张产品图做一张 21:9 黑五横幅" rows={3} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); void start(); } }}/>
      {!!files.length && <ul>{files.map((file, index) => <li key={index}>{file.name}<button type="button" aria-label={`移除${file.name}`} onClick={() => setFiles(items => items.filter((_, i) => i !== index))}><X size={12}/></button></li>)}</ul>}
      <footer><button type="button" className="button secondary" disabled={busy} onClick={() => attachmentInput.current?.click()}><Paperclip size={15}/>添加资料</button><input ref={attachmentInput} type="file" multiple hidden disabled={busy} onChange={event => { setFiles(items => [...items, ...Array.from(event.target.files || [])]); event.target.value = ''; }}/><span>{entryLabels[classifyTaskEntry(text)]}</span><button type="button" className="button primary" disabled={busy || !text.trim()} onClick={() => void start()}>{busy ? '正在准备…' : '开始'}<ArrowRight size={15}/></button></footer>
    </div>
    {choice && <div className="task-entry-choice" role="group" aria-label="确认任务意图"><p>这次先讨论，还是实际制作？</p><button type="button" className="button secondary" disabled={busy} onClick={() => void start('discussion')}>仅讨论</button><button type="button" className="button primary" disabled={busy} onClick={() => void start('single')}>开始制作</button><button type="button" className="button secondary" disabled={busy} onClick={() => void start('set')}>整套制作</button></div>}
    {error && <p role="alert">{error}</p>}
    <div className="task-entry-shortcuts"><button type="button" disabled={busy} onClick={() => void start('canvas')}><Grid2X2 size={15}/>直接打开空画布</button>{!compact && <><button type="button" onClick={() => setText('先帮我分析这份方案，不要生图')}>先讨论方案</button><button type="button" onClick={() => setText('给四种颜色做主图和 A+，英文和德文')}>开始整套制作</button></>}</div>
  </section>;
}
