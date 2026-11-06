import { resolveAutoImageSize, type ImageDimensions } from './imageSizing';
export const imageRatios = [
  "auto",
  "1:1",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
  "3:2",
  "2:3",
  "4:5",
  "5:4",
  "21:9",
] as const;
export type WorkbenchImageSettings = {
  enabled: boolean;
  ratio: (typeof imageRatios)[number];
  resolution: "1K" | "2K" | "4K";
  count: 1 | 2 | 3 | 4;
};
export function workbenchImageSettings(
  value?: Partial<WorkbenchImageSettings>,
): WorkbenchImageSettings {
  return {
    enabled: value?.enabled === true,
    ratio: imageRatios.includes(value?.ratio as WorkbenchImageSettings["ratio"])
      ? value!.ratio!
      : "1:1",
    resolution:
      value?.resolution === "1K" || value?.resolution === "4K"
        ? value.resolution
        : "2K",
    count:
      value?.count === 2 || value?.count === 3 || value?.count === 4
        ? value.count
        : 1,
  };
}
export function workbenchImageSize(settings: WorkbenchImageSettings) {
  if (settings.ratio === "auto") return undefined;
  const [w, h] = settings.ratio.split(":").map(Number);
  const edge = { "1K": 1024, "2K": 2048, "4K": 4096 }[settings.resolution];
  // Pixel-based providers receive dimensions; native providers also receive the resolution tier.
  return `${Math.round((edge * w) / Math.max(w, h) / 8) * 8}x${Math.round((edge * h) / Math.max(w, h) / 8) * 8}`;
}

export function resolveWorkbenchImageOutput(settings: WorkbenchImageSettings, prompt: string, references: ImageDimensions[] = []) {
  const resolved = settings.ratio === 'auto' ? resolveAutoImageSize(prompt, references[0], settings.resolution) : undefined;
  if (resolved?.conflict) throw new Error(resolved.warnings.join('；'));
  const size = resolved ? resolved.aspectRatio === 'auto' ? undefined : `${resolved.width}x${resolved.height}` : workbenchImageSize(settings);
  return {
    size,
    ...(resolved?.aspectRatio ? { aspectRatio: resolved.aspectRatio } : {}),
    imageResolution: settings.resolution,
    instruction: `输出要求：${resolved?.aspectRatio === 'auto' ? '根据本次提示词自动决定合适的画幅比例，不限定固定比例' : resolved ? `按${resolved.sourceLabel.split(' · ')[0]}执行，目标画幅 ${resolved.width}:${resolved.height}` : `比例 ${settings.ratio}`}，清晰度 ${settings.resolution}。${resolved && !resolved.aspectRatio ? '提示词中的像素尺寸用于确定比例，最终像素使用所选分辨率档位。' : ''}本次只生成一张完整图片，不要拼图。以这些输出参数为准。`,
  };
}
