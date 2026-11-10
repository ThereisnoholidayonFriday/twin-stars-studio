import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { demoArtworkArchive, demoArtworkName, renderDemoArtwork, type DemoArtwork } from '../demoArtwork';
import { downloadFile } from '../utils';

export type DemoImage = { blob: Blob; url: string };
export function useDemoImages(rows: DemoArtwork[]) {
  const cache = useRef(new Map<string, { signature: string; image: DemoImage }>());
  const [, invalidate] = useState(0);
  const [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const signature = JSON.stringify(rows);
  useEffect(() => {
    let cancelled = false;
    setError('');
    void (async () => {
      for (const row of rows) {
        if (cancelled) break;
        const rowSignature = JSON.stringify(row);
        if (cache.current.get(row.id)?.signature === rowSignature) continue;
        try {
          const blob = await renderDemoArtwork(row); if (cancelled) break;
          const previous = cache.current.get(row.id);
          const url = URL.createObjectURL(blob);
          cache.current.set(row.id, { signature: rowSignature, image: { url, blob } });
          if (previous) URL.revokeObjectURL(previous.image.url);
          invalidate(n => n + 1);
        } catch (cause) { if (!cancelled) setError((cause as Error).message); }
      }
    })();
    return () => { cancelled = true; };
  }, [signature, retry]);
  useEffect(() => () => { for (const value of cache.current.values()) URL.revokeObjectURL(value.image.url); cache.current.clear(); }, []);
  const images = new Map<string, DemoImage>();
  for (const row of rows) { const saved = cache.current.get(row.id); if (saved?.signature === JSON.stringify(row)) images.set(row.id, saved.image); }
  return { images, error, retry: () => setRetry(n => n + 1) };
}
export function DemoImageView({ art, image, onOpen }: { art: DemoArtwork; image?: DemoImage; onOpen?: () => void }) {
  return <button className="demo-preview-button" disabled={!image} aria-label={`放大 ${art.direction} ${art.title}`} onClick={onOpen}>
    {image ? <img className="demo-artwork" src={image.url} width={art.width} height={art.height} alt={`${art.direction} ${art.title} · 版式示意，非生成图片`}/> : <span className="demo-artwork-loading" role="status">正在准备示意图…</span>}
  </button>;
}
export function DemoImageDownload({ art, image }: { art: DemoArtwork; image?: DemoImage }) {
  return <button className="button secondary" disabled={!image} onClick={() => image && downloadFile(demoArtworkName(art), image.blob)}><Download size={14}/>下载 PNG</button>;
}
export function DemoArchiveDownload({ rows, images }: { rows: DemoArtwork[]; images: Map<string, DemoImage> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''); const pending = useRef(false);
  return <><button className="button primary" disabled={busy || !rows.length || rows.some(row => !images.has(row.id))} onClick={async () => {
    if (pending.current) return; pending.current = true; setBusy(true); setError('');
    try { const blob = await demoArtworkArchive(rows, new Map([...images].map(([id, image]) => [id, image.blob]))); downloadFile(`Twin-Stars-${rows.length}张演示图片.zip`, blob); }
    catch (cause) { setError((cause as Error).message); } finally { pending.current = false; setBusy(false); }
  }}><Download size={15}/>{busy ? '正在打包…' : `下载全部 ${rows.length} 张（ZIP）`}</button>{error && <p role="alert">{error}</p>}</>;
}
export function DemoImageDialog({ art, image, onClose }: { art: DemoArtwork; image: DemoImage; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.activeElement as HTMLElement; ref.current?.showModal(); return () => { ref.current?.close(); previous?.focus(); }; }, []);
  return <dialog ref={ref} className="demo-image-dialog" aria-label={`${art.direction} ${art.title} 示意图预览`} onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="demo-actions"><button className="button secondary" autoFocus onClick={onClose}>关闭预览</button><DemoImageDownload art={art} image={image}/></div>
    <img className="demo-artwork" src={image.url} alt={`${art.direction} ${art.title} 示意图`}/><p>{art.width} × {art.height} · 示例照片与排版，不是模型生成结果。</p>
  </dialog>;
}
