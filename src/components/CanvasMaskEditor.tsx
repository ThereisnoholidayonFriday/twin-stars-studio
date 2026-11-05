import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadPixels } from '../canvasPixels';

export default function CanvasMaskEditor({ source, value, onSave, onClose }: { source: string; value?: string; onSave: (value: string) => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [brush, setBrush] = useState(30), [erase, setErase] = useState(false), [error, setError] = useState(''), [ready, setReady] = useState(false);
  const drawing = useRef(false), previous = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { let alive = true; void (async () => {
    try {
      const image = await loadPixels(source); if (!alive || !canvas.current) return;
      canvas.current.width = image.width; canvas.current.height = image.height;
      if (value) { const saved = await loadPixels(value); if (alive) canvas.current?.getContext('2d')?.drawImage(saved.image, 0, 0, image.width, image.height); }
      setReady(true);
    } catch (cause) { if (alive) setError(String(cause)); }
  })(); return () => { alive = false; }; }, [source, value]);
  const paint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const element = event.currentTarget, rect = element.getBoundingClientRect(), context = element.getContext('2d')!;
    const point = { x: (event.clientX - rect.left) * element.width / rect.width, y: (event.clientY - rect.top) * element.height / rect.height };
    context.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    context.strokeStyle = '#fff'; context.fillStyle = '#fff'; context.lineWidth = brush * element.width / rect.width; context.lineCap = 'round'; context.lineJoin = 'round';
    context.beginPath(); context.moveTo(previous.current?.x ?? point.x, previous.current?.y ?? point.y); context.lineTo(point.x + .01, point.y); context.stroke(); previous.current = point;
  };
  const save = () => {
    const element = canvas.current!;
    const pixels = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
    if (!pixels.data.some((v, i) => i % 4 === 3 && v > 0)) { setError('先涂抹需要修改的区域。'); return; }
    // Stored mask is white over transparent. Convert to opaque black/white for providers.
    const mask = document.createElement('canvas'); mask.width = element.width; mask.height = element.height;
    const context = mask.getContext('2d')!; context.fillStyle = '#000'; context.fillRect(0, 0, mask.width, mask.height); context.drawImage(element, 0, 0);
    onSave(mask.toDataURL('image/png')); onClose();
  };
  return createPortal(<div className="canvas-mask-backdrop" onPointerDown={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label="编辑修复选区" className="canvas-mask-dialog">
      <header><strong>涂抹要修改的区域</strong><button onClick={onClose} aria-label="关闭选区编辑">×</button></header>
      <p>白色区域允许修改，其他区域保留原图。拖动涂抹，保存后执行节点。</p>
      <div className="canvas-mask-image"><img src={source} alt="原始图片"/><canvas ref={canvas} style={{ opacity: .55, touchAction: 'none' }}
        onPointerDown={e => { if (!ready) return; drawing.current = true; previous.current = null; e.currentTarget.setPointerCapture(e.pointerId); paint(e); }} onPointerMove={paint}
        onPointerUp={() => { drawing.current = false; previous.current = null; }} onPointerCancel={() => { drawing.current = false; }}/></div>
      {error && <p role="alert">{error}</p>}
      <footer><label>画笔 <input aria-label="选区画笔大小" type="range" min="4" max="100" value={brush} onChange={e => setBrush(Number(e.target.value))}/></label>
        <button aria-pressed={erase} onClick={() => setErase(!erase)}>橡皮擦</button><button onClick={() => canvas.current?.getContext('2d')?.clearRect(0, 0, canvas.current.width, canvas.current.height)}>清空</button><button disabled={!ready} onClick={save}>保存选区</button></footer>
    </section></div>, document.body);
}
