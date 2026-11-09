import { memo, type ImgHTMLAttributes } from 'react';
import { useImageThumbnail } from './useImageThumbnail';

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src?: string;
  sourceWidth?: number;
  sourceHeight?: number;
};

/** Display-only previews share the same decode as their source canvas card. */
function CanvasThumbnail({ src = '', sourceWidth, sourceHeight, ...props }: Props) {
  const preview = useImageThumbnail(src, typeof window !== 'undefined', sourceWidth && sourceHeight ? { width: sourceWidth, height: sourceHeight } : undefined);
  return <img {...props} src={preview} draggable={false} loading="lazy" decoding="async" onDragStart={event => event.preventDefault()}/>;
}

export default memo(CanvasThumbnail);
