type Size = { width: number; height: number; aspectRatio?: 'auto' };
export type ImageOutputTarget = {
  size: Size;
  count: number;
  resolution: "1K" | "2K" | "4K";
  nativeTier: boolean;
  nativeBudget?: number;
};
export function imageTargetLabel(target: ImageOutputTarget) {
  if (target.size.aspectRatio === 'auto') return `${target.resolution} · 模型根据提示词决定画幅`;
  return target.nativeTier
    ? target.nativeBudget
      ? `${target.resolution} · 服务商原生档位`
      : target.size.width === target.size.height
        ? `${{ "1K": 1024, "2K": 2048, "4K": 4096 }[target.resolution]} × ${{ "1K": 1024, "2K": 2048, "4K": 4096 }[target.resolution]} px（${target.resolution}）`
        : `${target.resolution} · 模型原生画幅`
    : `${target.size.width} × ${target.size.height} px`;
}
export function checkImageOutputs(images: Size[], target: ImageOutputTarget) {
  const errors: string[] = [];
  if (images.length !== target.count)
    errors.push(
      `数量不符：要求 ${target.count} 张，实际返回 ${images.length} 张`,
    );
  images.forEach((image, index) => {
    if (!image.width || !image.height) return;
    const edge = { "1K": 1024, "2K": 2048, "4K": 4096 }[target.resolution];
    // Native Gemini tiers have model-specific pixel rounding and roughly constant pixel area.
    const area =
      (image.width * image.height) / (target.nativeBudget || edge * edge);
    const ratioError = Math.abs(
      image.width / image.height / (target.size.width / target.size.height) - 1,
    );
    const automatic = target.size.aspectRatio === 'auto';
    const matches = target.nativeTier
      ? area >= 0.9 && area <= 1.3 && (automatic || ratioError < 0.02)
      : automatic ? Math.max(image.width, image.height) === edge
        : image.width === target.size.width && image.height === target.size.height;
    if (!matches)
      errors.push(
        `第 ${index + 1} 张尺寸不符：要求 ${imageTargetLabel(target)}，实际 ${image.width} × ${image.height} px`,
      );
  });
  return errors;
}
