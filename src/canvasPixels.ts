/** Pixel operations keep alpha, exact source pixels, and real dimensions. */
export async function loadPixels(url: string) {
  const image = new Image();
  if (/^https?:/i.test(url)) image.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('无法读取图片像素，请先保存图片到项目。')); image.src = url; });
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!width || !height || width * height > 64 * 1024 * 1024) throw new Error('图片尺寸无效或超过 6400 万像素。');
  return { image, width, height };
}
export function pixelCanvas(width: number, height: number) {
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) || width * height > 64 * 1024 * 1024) throw new Error('目标尺寸过大或无效。');
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('无法创建图片画布。');
  return { canvas, context };
}
export async function applySubjectMask(source: string, mask: string, softness = 0) {
  const [original, matte] = await Promise.all([loadPixels(source), loadPixels(mask)]);
  if (Math.abs(original.width / original.height - matte.width / matte.height) / (original.width / original.height) > .03) throw new Error('蒙版比例与原图不一致，未输出错误抠图。');
  const { canvas, context } = pixelCanvas(original.width, original.height);
  if (softness) context.filter = `blur(${softness}px)`;
  context.drawImage(matte.image, 0, 0, canvas.width, canvas.height); context.filter = 'none';
  const alpha = context.getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0, light = 0, colored = 0;
  for (let i = 0; i < alpha.data.length; i += 4) {
    const r = alpha.data[i], g = alpha.data[i + 1], b = alpha.data[i + 2];
    const value = Math.round((r + g + b) / 3);
    if (value < 32) dark++; if (value > 223) light++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 35) colored++;
    alpha.data[i + 3] = value;
  }
  const total = canvas.width * canvas.height;
  if (!dark || !light || colored / total > .05) throw new Error('模型没有返回有效黑白主体蒙版，已停止；不会用实色背景冒充透明图片。');
  context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(original.image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const background = context.createImageData(canvas.width, canvas.height);
  background.data.set(pixels.data);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data[i + 3] = Math.round(pixels.data[i + 3] * alpha.data[i + 3] / 255);
    background.data[i + 3] = Math.round(background.data[i + 3] * (255 - alpha.data[i + 3]) / 255);
  }
  context.putImageData(pixels, 0, 0); const foreground = canvas.toDataURL('image/png');
  context.putImageData(background, 0, 0);
  return { foreground, background: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
}
export async function protectOutsideMask(originalUrl: string, editedUrl: string, maskUrl: string) {
  const masked = await applySubjectMask(editedUrl, maskUrl);
  const [original, edited] = await Promise.all([loadPixels(originalUrl), loadPixels(masked.foreground)]);
  const { canvas, context } = pixelCanvas(original.width, original.height);
  context.drawImage(original.image, 0, 0);
  context.drawImage(edited.image, 0, 0, original.width, original.height);
  return canvas.toDataURL('image/png');
}
export async function restoreOutpaintCenter(originalUrl: string, generatedUrl: string, width: number, height: number) {
  const [original, generated] = await Promise.all([loadPixels(originalUrl), loadPixels(generatedUrl)]);
  if (width < original.width || height < original.height) throw new Error('扩图尺寸不能小于原图。');
  const { canvas, context } = pixelCanvas(width, height);
  context.drawImage(generated.image, 0, 0, width, height);
  context.drawImage(original.image, Math.floor((width - original.width) / 2), Math.floor((height - original.height) / 2));
  return canvas.toDataURL('image/png');
}
export async function composeGrid(urls: string[], params: Record<string, unknown>, width: number, height: number) {
  const [columns, rows] = String(params.grid || '2x2').split('x').map(Number);
  if (!columns || !rows || urls.length > rows * columns || !urls.length) throw new Error('图片数量超过所选宫格容量，或没有图片。');
  const gap = Number(params.gap ?? 16), cellWidth = (width - gap * (columns + 1)) / columns, cellHeight = (height - gap * (rows + 1)) / rows;
  if (cellWidth < 1 || cellHeight < 1) throw new Error('间距过大，请增大画布或减小间距。');
  const { canvas, context } = pixelCanvas(width, height);
  context.fillStyle = params.fill === 'black' ? '#000' : params.fill === 'gray' ? '#eee' : '#fff'; context.fillRect(0, 0, width, height);
  for (let i = 0; i < urls.length; i++) {
    const original = await loadPixels(urls[i]);
    const scale = params.fit === 'contain' ? Math.min(cellWidth / original.width, cellHeight / original.height) : Math.max(cellWidth / original.width, cellHeight / original.height);
    const x = gap + (i % columns) * (cellWidth + gap), y = gap + Math.floor(i / columns) * (cellHeight + gap);
    context.save(); context.beginPath(); context.rect(x, y, cellWidth, cellHeight); context.clip();
    context.drawImage(original.image, x + (cellWidth - original.width * scale) / 2, y + (cellHeight - original.height * scale) / 2, original.width * scale, original.height * scale); context.restore();
  }
  return canvas.toDataURL('image/png');
}
