import { memo, useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { useImageThumbnail } from './useImageThumbnail';

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  viewportOnly?: boolean;
};

/** Display-only previews share the same decode as their source canvas card. */
function CanvasThumbnail({ src = '', sourceWidth, sourceHeight, viewportOnly = false, ...props }: Props) {
  const element = useRef<HTMLImageElement>(null), [visible, setVisible] = useState(!viewportOnly);
  useEffect(() => {
    if (!viewportOnly || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), { rootMargin: '160px' });
    if (element.current) observer.observe(element.current);
    return () => observer.disconnect();
  }, [viewportOnly]);
  const preview = useImageThumbnail(visible ? src : '', typeof window !== 'undefined', sourceWidth && sourceHeight ? { width: sourceWidth, height: sourceHeight } : undefined);
  return <img {...props} ref={element} src={preview} draggable={false} loading="lazy" decoding="async" onDragStart={event => event.preventDefault()}/>;
}

export default memo(CanvasThumbnail);
