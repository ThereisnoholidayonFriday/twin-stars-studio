export const chatRatios = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '4:5', '5:4', '21:9'];
export const chatResolutions = ['1K', '2K', '4K'];
export function chatImageOptions(value = {}) {
  const ratio = value.ratio ?? '1:1', resolution = value.resolution ?? '2K';
  if (!chatRatios.includes(ratio) || !chatResolutions.includes(resolution)) throw new Error('请选择支持的图片比例和分辨率');
  const [w, h] = ratio.split(':').map(Number), edge = { '1K': 1024, '2K': 2048, '4K': 4096 }[resolution];
  const width = Math.round(edge * w / Math.max(w, h) / 8) * 8;
  const height = Math.round(edge * h / Math.max(w, h) / 8) * 8;
  return { ratio, resolution, width, height, size: `${width}x${height}` };
}
