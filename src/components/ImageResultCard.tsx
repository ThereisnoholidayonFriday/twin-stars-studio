import { useImageThumbnail } from './useImageThumbnail';
import { Grid2X2, ImagePlus, RefreshCw } from 'lucide-react';
import './ImageResultCard.css';

/** Shared presentation for image results; provenance remains on the task record. */
export default function ImageResultCard({ url, name, onPreview, onRegenerate, onReference, onCanvas, busy = false, canvasPreview = false, aspectRatio, showActions = true }: {
  url: string; name: string; onPreview: () => void; onRegenerate: () => void;
  onReference: () => void; onCanvas: () => void; busy?: boolean; canvasPreview?: boolean; aspectRatio?: number; showActions?: boolean;
}) {
  const preview = useImageThumbnail(url, canvasPreview);
  return <div className="image-result-card">
    <button type="button" className="image-result-preview nodrag nopan" aria-label={`预览${name}`} onClick={onPreview}>
      <img src={preview} style={aspectRatio ? { aspectRatio } : undefined} alt={name} draggable={false} loading="lazy" decoding="async"/>
    </button>
    {showActions && <div className="image-result-actions nodrag nopan" onDoubleClick={e => e.stopPropagation()}>
      <button type="button" title="再次生成" aria-label="再次生成" disabled={busy} onClick={onRegenerate}><RefreshCw size={17}/></button>
      <button type="button" title="引用" aria-label="引用" onClick={onReference}><ImagePlus size={17}/></button>
      <button type="button" title="在画布打开" aria-label="在画布打开" onClick={onCanvas}><Grid2X2 size={17}/></button>
    </div>}
  </div>;
}
