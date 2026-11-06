export type ImageResolution = '1K' | '2K' | '4K';
export type ImageDimensions = { width: number; height: number };
export const AUTO_SIZE_RULE = 'Auto：优先使用提示词中的图片尺寸或比例，否则使用第一张参考图比例，结合所选分辨率生成；都没有时由模型根据提示词决定画幅。';
export type AutoImageSize = ImageDimensions & {
  source: 'prompt-pixels' | 'prompt-ratio' | 'reference' | 'model';
  sourceLabel: string;
  aspectRatio?: 'auto';
  conflict: boolean;
  warnings: string[];
};
const edges = { '1K': 1024, '2K': 2048, '4K': 4096 };
export function imageResolution(value?: string): ImageResolution {
  return value === '1K' || value === '4K' ? value : '2K';
}

/** Auto resolves a ratio, then applies the chosen resolution. It never pins a
 * default ratio when the prompt and first reference leave it unspecified. */
export function resolveAutoImageSize(prompt: string, reference?: ImageDimensions, resolution: ImageResolution = '2K'): AutoImageSize {
  const edge = edges[resolution], declarations: { width: number; height: number; source: 'prompt-pixels' | 'prompt-ratio' }[] = [];
  const text = prompt.replace(/：/g, ':');
  for (const match of text.matchAll(/(?<![\d.])(\d{2,6})\s*(?:px|像素)?\s*[xX×*＊]\s*(\d{2,6})\s*(?:px|像素)?(?![\d.])/g)) {
    // Product measurements are evidence, not output canvas instructions.
    if (/^\s*(?:mm|cm|m\b|inches?\b|毫米|厘米|米|英寸)/i.test(text.slice(match.index! + match[0].length))) continue;
    declarations.push({ width: Number(match[1]), height: Number(match[2]), source: 'prompt-pixels' });
  }
  for (const match of text.matchAll(/(?:宽(?:度)?\s*[:为]?\s*(\d{2,6})\s*(?:px|像素)?\s*[,，;；、x×\s]*高(?:度)?\s*[:为]?\s*(\d{2,6})\s*(?:px|像素)?)/gi)) {
    if (/^\s*(?:mm|cm|m\b|inches?\b|毫米|厘米|米|英寸)/i.test(text.slice(match.index! + match[0].length))) continue;
    declarations.push({ width: Number(match[1]), height: Number(match[2]), source: 'prompt-pixels' });
  }
  // Labelled ratios allow arbitrary numeric values; standalone ratios are
  // restricted to image conventions so timestamps and product counts stay data.
  for (const match of text.matchAll(/(?:宽高比|长宽比|比例|画幅|aspect\s*ratio)\s*(?:为|是)?\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)\s*[:/]\s*(\d{1,3}(?:\.\d+)?)(?![\d.])/gi)) declarations.push({ width: Number(match[1]), height: Number(match[2]), source: 'prompt-ratio' });
  for (const match of text.matchAll(/(?<![\d.:/])(?:1:1|2:3|3:2|3:4|4:3|4:5|5:4|9:16|16:9|21:9)(?![\d.:/])/g)) {
    const [width, height] = match[0].split(':').map(Number);
    declarations.push({ width, height, source: 'prompt-ratio' });
  }
  const first = declarations[0];
  const source = first?.source || (reference ? 'reference' : 'model');
  const sourceLabel = ({ 'prompt-pixels': '提示词尺寸比例', 'prompt-ratio': '提示词比例', reference: '第一张参考图比例', model: '模型根据提示词决定画幅' })[source] + ` · ${resolution}`;
  if (!first && !reference) {
    // Dimensions are only for the local progress placeholder, not request fields.
    return { width: edge, height: edge, source, sourceLabel, aspectRatio: 'auto', conflict: false, warnings: [] };
  }
  const selected = first || reference!;
  const ratio = selected.width / selected.height;
  const invalid = !Number.isFinite(ratio) || selected.width <= 0 || selected.height <= 0;
  const width = invalid ? edge : Math.round(ratio >= 1 ? edge : edge * ratio);
  const height = invalid ? edge : Math.round(ratio >= 1 ? edge / ratio : edge);
  const conflict = invalid || Math.min(width, height) < 64 || declarations.some(value => value.width <= 0 || value.height <= 0 || Math.abs(value.width / value.height / ratio - 1) > 0.001);
  return { width, height, source, sourceLabel, conflict, warnings: conflict ? [first ? '提示词中的图片尺寸或比例冲突、无效，请明确一个输出画幅。' : '无法读取第一张参考图的有效比例，请重新添加该图片。'] : [] };
}
