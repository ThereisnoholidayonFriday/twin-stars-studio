import { encodePart } from '../inlineContent';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { studioCall } from '../studioServices';
import { invocableSkills, skillQueryAt, type InvocableSkill, type SkillQuery } from '../skillInvocation';
import './SkillPicker.css';

export function useSkillPicker(text: string, setText: (text: string) => void, input: RefObject<HTMLTextAreaElement | null>) {
  const [query, setQuery] = useState<SkillQuery | null>(null);
  const [skills, setSkills] = useState<InvocableSkill[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const close = (e: Event) => { if (e.type === 'keydown' && (e as globalThis.KeyboardEvent).key !== 'Escape') return; if (!menuRef.current?.contains(e.target as Node) && e.target !== input.current) setQuery(null); }; document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close); return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', close); }; }, []);
  const id = useId();
  const open = !!query;
  useEffect(() => {
    if (!open) return;
    const token = ++request.current;
    setLoading(true); setError('');
    void studioCall<InvocableSkill[]>('skills.list').then(list => {
      if (request.current === token) setSkills(invocableSkills(list));
    }).catch(e => { if (request.current === token) setError(e.message); }).finally(() => { if (request.current === token) setLoading(false); });
    return () => { request.current++; };
  }, [open]);
  useEffect(() => { if (!text) setQuery(null); }, [text]);
  const items = skills.filter(skill => !query?.query || `${skill.name} ${skill.description || ''}`.toLowerCase().includes(query.query.toLowerCase())).slice(0, 12);
  const update = (value: string, caret: number) => { setQuery(skillQueryAt(value, caret)); setIndex(0); };
  const close = () => setQuery(null);
  const choose = (skill: InvocableSkill) => {
    if (!query) return;
    const token = encodePart({ type: 'skill', id: skill.id, version: skill.version, label: skill.name });
    const next = { text: text.slice(0, query.start) + token + ' ' + text.slice(query.end), caret: query.start + token.length + 1 };
    setText(next.text); close();
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next.caret, next.caret); });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229) return false;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return true; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setIndex(i => (i + (event.key === 'ArrowDown' ? 1 : -1) + Math.max(items.length, 1)) % Math.max(items.length, 1)); return true;
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      if (items[index] && !loading && !error) { event.preventDefault(); choose(items[index]); return true; }
      if (event.key === 'Enter') { event.preventDefault(); return true; }
    }
    return false;
  };
  return { update, close, onKeyDown, inputProps: {
    'aria-controls': open ? id : undefined,
    'aria-expanded': open,
    'aria-activedescendant': open && items[index] ? `${id}-${index}` : undefined,
  }, menu: open ? <div ref={menuRef} className="skill-picker" onMouseDown={e => e.preventDefault()}>
    <header><span>调用 Skill <small>/ 或 $ · 仅用于本次消息</small></span><button type="button" aria-label="关闭 Skill 候选" onClick={close}>×</button></header>
    <div id={id} role="listbox" aria-label="Skill 候选">
      {loading ? <p role="status">正在读取 Skill…</p> : error ? <p role="alert">{error}</p> : items.length ? items.map((skill, i) => <button id={`${id}-${i}`} type="button" role="option" aria-selected={i === index} key={skill.id + skill.version} className={i === index ? 'active' : ''} onMouseEnter={() => setIndex(i)} onClick={() => choose(skill)}><span className="skill-picker-symbol">{query.prefix}</span><span><strong>{skill.name}</strong><small>{skill.description || '自定义工作方法'}{skill.status === 'partial' ? ' · 部分支持' : ''}</small></span></button>) : <p>{skills.length ? '没有匹配的 Skill，试试其他关键词。' : '还没有可调用的 Skill，请先在设置 → Skill 管理中安装并启用。'}</p>}
    </div>
    <footer>↑ ↓ 选择 · Enter / Tab 插入 · Esc 关闭</footer>
  </div> : null };
}
