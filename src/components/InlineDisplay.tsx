import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { InlinePart } from '../inlineContent';
import './InlineInput.css';

export function ImageReferencePreview({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => { const close = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; document.addEventListener('keydown', close, true); return () => document.removeEventListener('keydown', close, true); }, [onClose]);
  return createPortal(<div className="inline-image-preview" role="dialog" aria-label="图片预览" aria-modal="true" onClick={onClose}><button aria-label="关闭图片预览" onClick={onClose}><X size={20}/></button><img src={url} alt="引用图片" onClick={e => e.stopPropagation()}/></div>, document.body);
}
export default function InlineDisplay({ parts, images = [] }: { parts: InlinePart[]; images?: {id:string;url:string;deletedAt?:string}[] }) {
  const [preview,setPreview] = useState('');
  return <>{parts.map((part,i) => {
    if(part.type === 'text') return <span key={i}>{part.text}</span>;
    const image = part.type === 'image' ? images.find(a => a.id === part.id && !a.deletedAt) : undefined;
    return <span key={i} className={`inline-token inline-${part.type}`} title={part.type === 'skill' ? `${part.label} · ${part.version || ''}` : part.label}>
      {part.type === 'image' ? image ? <button className="inline-image-open" title="预览图片" onClick={() => setPreview(image.url)}><img src={image.url} alt=""/>{part.label}</button> : `${part.label}（引用不可用）` : `${part.type === 'member' ? '@' : '✦'} ${part.label}`}
    </span>;
  })}{preview && <ImageReferencePreview url={preview} onClose={() => setPreview('')}/>}</>;
}
