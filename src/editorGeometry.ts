export function editorDimension(value: number, fallback = 1024) {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.round(value)) : fallback;
}
export function transformedSize(value: number, scale: number, minimum: number) {
  const result = Math.abs(value * scale);
  return Number.isFinite(result) ? Math.max(minimum, result) : Math.max(minimum, value);
}
export function editorFitScale(width: number, height: number, containerWidth: number, containerHeight: number, zoom: number) {
  const fit = Math.min(Math.max(1, containerWidth - 72) / width, Math.max(1, containerHeight - 72) / height, 1);
  return Math.max(0.001, fit) * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
}
export function pixelBounds(rect: { x: number; y: number; width: number; height: number }) {
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) throw new Error('图层边界无效，无法导出');
  const left = Math.floor(rect.x), top = Math.floor(rect.y);
  return { left, top, width: Math.ceil(rect.x + rect.width) - left, height: Math.ceil(rect.y + rect.height) - top };
}
