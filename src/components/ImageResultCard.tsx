import { useImageThumbnail } from './useImageThumbnail';
import { useRef, type MouseEvent, type PointerEvent } from 'react';
import type { ThumbnailSourceSize } from '../imageThumbnail';
import { Grid2X2, ImagePlus, RefreshCw, Pencil } from 'lucide-react';
import './ImageResultCard.css';

/** Shared presentation for image results; provenance remains on the task record. */
export default function ImageResultCard({ url, name, onPreview, onRegenerate, onReference, onCanvas, onEdit, busy = false, canvasPreview = false, aspectRatio, showActions = true, sourceSize }: {
  url: string; name: string; onPreview: () => void; onRegenerate: () => void;
  onReference: () => void; onCanvas: () => void; onEdit?: () => void; busy?: boolean; canvasPreview?: boolean; aspectRatio?: number; showActions?: boolean; sourceSize?: ThumbnailSourceSize;
}) {
  const preview = useImageThumbnail(url, canvasPreview && typeof window !== 'undefined', sourceSize);
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | undefined>(undefined);
  const previewProps = {
    className: `image-result-preview${canvasPreview ? ' canvas-node-drag-surface' : ' nodrag nopan'}`,
    'aria-label': `预览${name}`,
    draggable: false,
    onPointerDown: (event: PointerEvent<HTMLElement>) => { if (canvasPreview) gesture.current = { x: event.clientX, y: event.clientY, dragged: false }; },
    onPointerMove: (event: PointerEvent<HTMLElement>) => { const start = gesture.current; if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) start.dragged = true; },
    onDragStart: (event: React.DragEvent<HTMLElement>) => event.preventDefault(),
    onClick: (event: MouseEvent<HTMLElement>) => {
      const start = gesture.current;
      gesture.current = undefined;
      if (canvasPreview && event.detail !== 0 && start && (start.dragged || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4)) {
        event.preventDefault(); event.stopPropagation(); return;
      }
      // Canvas owns pointer selection, including Shift toggle and Ctrl marquee.
      // Calling configure here would discard the selection before the node sees it.
      if (!canvasPreview) onPreview();
    },
  };
  // Stored/imported dimensions may be stale. Reserve that ratio while loading,
  // then let the decoded canvas image determine its own bounds without letterboxing.
  const image = <img src={preview} style={aspectRatio ? { aspectRatio: canvasPreview ? `auto ${aspectRatio}` : aspectRatio } : undefined} alt={name} draggable={false} loading="lazy" decoding="async"/>;
  return <div className="image-result-card">
    {canvasPreview ? <div {...previewProps} role="button" tabIndex={0} onKeyDown={event => {
      if (event.key !== 'Enter') return;
      event.preventDefault(); event.stopPropagation(); onPreview();
    }}>{image}</div> : <button {...previewProps} type="button">{image}</button>}
    {showActions && <div className="image-result-actions nodrag nopan" onDoubleClick={e => e.stopPropagation()}>
      {onEdit && <button type="button" title="修改这张" aria-label="修改这张" disabled={busy} onClick={onEdit}><Pencil size={17}/></button>}
      <button type="button" title="再次生成" aria-label="再次生成" disabled={busy} onClick={onRegenerate}><RefreshCw size={17}/></button>
      <button type="button" title="引用" aria-label="引用" onClick={onReference}><ImagePlus size={17}/></button>
      <button type="button" title="在画布打开" aria-label="在画布打开" onClick={onCanvas}><Grid2X2 size={17}/></button>
    </div>}
  </div>;
}
