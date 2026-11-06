import { ImageReferencePreview } from './InlineDisplay';
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import { decodeParts, displayInline, encodePart, type InlinePart } from '../inlineContent';
import './InlineInput.css';

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & { imageSources?: { id: string; url: string }[] };
function nodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
  if (node instanceof HTMLElement && node.dataset.inline) return node.dataset.inline;
  if (node.nodeName === 'BR') return '\n';
  return Array.from(node.childNodes).map((n, i) => (i && ['DIV', 'P'].includes(n.nodeName) ? '\n' : '') + nodeText(n)).join('');
}
export function insertInline(input: HTMLTextAreaElement | null, part: InlinePart, setValue: (value: string) => void) {
  if (!input) return;
  const start = input.selectionStart ?? input.value.length, raw = encodePart(part);
  setValue(input.value.slice(0, start) + raw + input.value.slice(input.selectionEnd ?? start));
  requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + raw.length, start + raw.length); });
}
const InlineInput = forwardRef<HTMLTextAreaElement, Props>(function InlineInput(props, forwarded) {
  const { imageSources = [], value = '', onChange, onKeyDown, onClick, onPaste, onFocus, onBlur, className = '', placeholder, disabled, style, rows: _rows, ...rest } = props;
  const [preview, setPreview] = useState('');
  const root = useRef<HTMLDivElement>(null), rawRef = useRef(String(value));
  const caret = useRef({ start: String(value).length, end: String(value).length });
  const undo = useRef<string[]>([]), redo = useRef<string[]>([]), composing = useRef(false);
  function readSelection() {
    const selection = window.getSelection(); const el = root.current;
    if (!el || !selection?.rangeCount || !el.contains(selection.anchorNode) || !el.contains(selection.focusNode)) return caret.current;
    const range = selection.getRangeAt(0), before = range.cloneRange(); before.selectNodeContents(el); before.setEnd(range.startContainer, range.startOffset);
    const start = nodeText(before.cloneContents());
    caret.current = { start: start.length, end: start.length + nodeText(range.cloneContents()).length };
    return caret.current;
  }
  function select(start: number, end: number) {
    const el = root.current; if (!el) return;
    const locate = (offset: number): [Node, number] => {
      let remaining = offset;
      for (const n of Array.from(el.childNodes)) {
        const len = nodeText(n).length;
        if (remaining <= len) {
          if (n.nodeType === Node.TEXT_NODE) return [n, Math.min(remaining, len)];
          return [el, Array.from(el.childNodes).indexOf(n) + (remaining > 0 ? 1 : 0)];
        }
        remaining -= len;
      }
      return [el, el.childNodes.length];
    };
    const range = document.createRange(); const a = locate(start), b = locate(end);
    range.setStart(...a); range.setEnd(...b); window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(range); caret.current = { start, end };
  }
  function render(raw: string) {
    const el = root.current; if (!el) return;
    el.replaceChildren();
    for (const part of decodeParts(raw)) {
      if (part.type === 'text') { el.append(document.createTextNode(part.text)); continue; }
      const chip = document.createElement('span'); chip.contentEditable = 'false'; chip.dataset.inline = encodePart(part); chip.className = `inline-token inline-${part.type}`; chip.title = part.label;
      const imageUrl = imageSources.find(image => image.id === part.id)?.url || part.url;
      if (part.type === 'image' && imageUrl && /^(data:image\/|blob:|https?:|twin-stars:)/.test(imageUrl)) { const img = document.createElement('img'); img.src = imageUrl; img.alt = ''; chip.append(img); }
      chip.append(document.createTextNode(`${part.type === 'member' ? '@ ' : part.type === 'skill' ? '✦ ' : ''}${part.label}`));
      el.append(chip);
    }
  }
  function emit(raw: string) {
    rawRef.current = raw;
    onChange?.({ target: root.current, currentTarget: root.current } as unknown as React.ChangeEvent<HTMLTextAreaElement>);
  }
  useImperativeHandle(forwarded, () => {
    const el = root.current!;
    Object.defineProperties(el, { value: { configurable: true, get: () => rawRef.current }, selectionStart: { configurable: true, get: () => readSelection().start }, selectionEnd: { configurable: true, get: () => readSelection().end }, setSelectionRange: { configurable: true, value: select } });
    return el as unknown as HTMLTextAreaElement;
  });
  // Also provide the textarea-compatible event contract when no ref is supplied.
  useLayoutEffect(() => {
    const el = root.current!;
    if (!Object.getOwnPropertyDescriptor(el, 'value')) Object.defineProperties(el, { value: { configurable: true, get: () => rawRef.current }, selectionStart: { configurable: true, get: () => readSelection().start }, selectionEnd: { configurable: true, get: () => readSelection().end } });
    const raw = String(value);
    if (!composing.current && nodeText(el) !== raw) {
      if (rawRef.current !== raw) { undo.current.push(rawRef.current); redo.current = []; }
      const focused = document.activeElement === el; const oldCaret = readSelection(); render(raw); if (focused) select(Math.min(oldCaret.start, raw.length), Math.min(oldCaret.end, raw.length));
    }
    for (const chip of el.querySelectorAll<HTMLElement>('[data-inline]')) {
      const part = decodeParts(chip.dataset.inline || '')[0];
      if (part?.type !== 'image') continue;
      const source = imageSources.find(image => image.id === part.id)?.url || part.url;
      if (source && /^(data:image\/|blob:|https?:|twin-stars:)/.test(source)) {
        let img = chip.querySelector('img'); if (!img) { img = document.createElement('img'); img.alt = ''; chip.prepend(img); }
        if (img.getAttribute('src') !== source) img.src = source;
      }
    }
    rawRef.current = raw;
  }, [value, imageSources]);
  const input = () => { const raw = nodeText(root.current!); if (raw !== rawRef.current) { undo.current.push(rawRef.current); redo.current = []; } readSelection(); emit(raw); };
  return <><div {...rest as any} ref={root} role="textbox" aria-multiline="true" aria-disabled={disabled} data-placeholder={placeholder} className={`inline-input ${className}`} style={style} contentEditable={!disabled} suppressContentEditableWarning
    onDoubleClick={e => { const chip=(e.target as HTMLElement).closest<HTMLElement>('[data-inline]'); const part=chip && decodeParts(chip.dataset.inline || '')[0]; if(part?.type==='image') { const source=imageSources.find(a=>a.id===part.id)?.url || part.url; if(source) { e.preventDefault(); e.stopPropagation(); setPreview(source); } } }}
    onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; input(); }} onInput={input}
    onFocus={onFocus as any} onBlur={e => { readSelection(); onBlur?.(e as any); }} onClick={e => { readSelection(); onClick?.(e as any); }}
    onCopy={e => { const selection = window.getSelection(); if (!selection?.rangeCount) return; const raw = nodeText(selection.getRangeAt(0).cloneContents()); e.clipboardData.setData('text/plain', displayInline(raw)); e.clipboardData.setData('application/x-chatstars-inline', raw); e.preventDefault(); }}
    onCut={e => { if (disabled) return; const c = readSelection(); if (c.start === c.end) return; const raw = rawRef.current.slice(c.start, c.end); e.clipboardData.setData('text/plain', displayInline(raw)); e.clipboardData.setData('application/x-chatstars-inline', raw); e.preventDefault(); const next = rawRef.current.slice(0, c.start) + rawRef.current.slice(c.end); undo.current.push(rawRef.current); redo.current = []; render(next); select(c.start, c.start); emit(next); }}
    onPaste={e => { onPaste?.(e as any); if (e.defaultPrevented) return; e.preventDefault(); const raw = e.clipboardData.getData('application/x-chatstars-inline') || e.clipboardData.getData('text/plain'); const c = readSelection(); const next = rawRef.current.slice(0, c.start) + raw + rawRef.current.slice(c.end); undo.current.push(rawRef.current); redo.current = []; render(next); select(c.start + raw.length, c.start + raw.length); emit(next); }}
    onKeyDown={e => {
      if (composing.current || e.nativeEvent.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) { e.preventDefault(); const back = e.key.toLowerCase() === 'z' && !e.shiftKey; const from = back ? undo.current : redo.current, to = back ? redo.current : undo.current; const next = from.pop(); if (next !== undefined) { to.push(rawRef.current); render(next); select(next.length, next.length); emit(next); } return; }
      onKeyDown?.(e as any); if (e.defaultPrevented) return;
      if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertText', false, '\n'); }
    }} />{preview && <ImageReferencePreview url={preview} onClose={() => setPreview('')}/>}</>;
});
export default InlineInput;
