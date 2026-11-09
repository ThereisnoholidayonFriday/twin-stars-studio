import { modelRequest, type ModelResult } from './modelApi';
import { type ModelCapability } from './modelCapabilities';
import type { ModelConfig } from './types';

export function capabilityProbeInput(capability: ModelCapability, image?: string, mask?: string) {
  if (['vision', 'edit', 'mask'].includes(capability) && !image) throw new Error('请先上传测试图片。');
  if (capability === 'mask' && !mask) throw new Error('请上传与测试图片同尺寸的黑白蒙版。');
  if (capability === 'text' || capability === 'vision') return {
    action: 'chat' as const,
    options: { messages: [{ role: 'user' as const, content: capability === 'text' ? '请仅回复：连接正常。' : '请用一句话描述这张测试图片中实际可见的主要内容，不要猜测。', ...(image && capability === 'vision' ? { images: [image] } : {}) }] },
  };
  return {
    action: 'image' as const,
    options: {
      prompt: capability === 'image' ? '白色背景上的一个蓝色圆形，无文字。只输出一张图片。' : capability === 'edit' ? '保留参考图片主体结构，将背景改为浅蓝色。只输出一张图片。' : '仅将蒙版透明区域改成蓝色，不透明区域保持原样。只输出一张图片。',
      images: capability === 'image' ? [] : [image!],
      ...(capability === 'mask' ? { mask } : {}),
    },
  };
}

// A response proves that this request format was accepted, not output quality.
// Network, quota and authentication failures do not prove a missing capability.
export function capabilityProbeOutcome(capability: ModelCapability, result: ModelResult): 'verified' | 'failed' | 'unverified' {
  if (result.ok && !result.connectionOnly && !result.models && !result.outputTruncated &&
    (['text', 'vision'].includes(capability) ? !!result.text?.trim() : !!result.images?.some(image => typeof image === 'string' && image.trim()))) return 'verified';
  const message = result.error || '';
  if (!result.ok && [400, 422].includes(result.httpStatus || 0) &&
    /(?:model|模型).{0,90}(?:does not support|doesn't support|not support|不支持).{0,60}(?:image|vision|mask|text|chat|图片|图像|视觉|蒙版|文本|对话)|(?:image|vision|mask|text|chat|图片|图像|视觉|蒙版|文本|对话).{0,40}(?:not supported|unsupported|不支持)/i.test(message)) return 'failed';
  return 'unverified';
}

export async function probeModelCapability(model: ModelConfig, capability: ModelCapability, token: string, signal: AbortSignal, image?: string, mask?: string) {
  if (capability === 'mask' && image && mask) mask = await prepareCapabilityMask(image, mask);
  signal.throwIfAborted();
  const request = capabilityProbeInput(capability, image, mask);
  return modelRequest(model, request.action, { ...request.options, token, signal });
}

export function blackWhiteMaskToAlpha(pixels: Uint8ClampedArray) {
  const output = new Uint8ClampedArray(pixels.length);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] !== 255) throw new Error('请使用不透明黑白蒙版：白色代表修改区域，黑色代表保留区域。');
    const luminance = Math.round(pixels[offset] * .2126 + pixels[offset + 1] * .7152 + pixels[offset + 2] * .0722);
    output[offset] = output[offset + 1] = output[offset + 2] = 255;
    output[offset + 3] = 255 - luminance;
  }
  return output;
}

async function prepareCapabilityMask(source: string, mask: string) {
  const load = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('无法读取测试图片或蒙版。')); image.src = url; });
  const [image, selection] = await Promise.all([load(source), load(mask)]);
  if (image.naturalWidth !== selection.naturalWidth || image.naturalHeight !== selection.naturalHeight) throw new Error('蒙版尺寸必须与测试图片一致。');
  if (image.naturalWidth * image.naturalHeight > 16_777_216) throw new Error('能力测试图片最多支持 1600 万像素，请缩小后重试。');
  const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d'); if (!context) throw new Error('无法准备选区蒙版。');
  context.drawImage(selection, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height); data.data.set(blackWhiteMaskToAlpha(data.data)); context.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}
