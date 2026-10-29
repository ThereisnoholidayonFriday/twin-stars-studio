import { createOperationParams, parseAspectRatio } from "./canvasOperations";
import type {
  OperationId,
  OperationParams,
  PixelSize,
} from "./canvasOperations";

export type LocalImageOperationId =
  | "crop"
  | "rotate"
  | "split"
  | "upscale"
  | "resize"
  | "outpaint"
  | "color-adjust";
export type ImageRect = { x: number; y: number; width: number; height: number };
export type LocalImagePlan = PixelSize & {
  sourceRect: ImageRect;
  destinationRect: ImageRect;
  rotation: 0 | 90 | 180 | 270;
  label: string;
  background?: string;
  filter?: string;
  notice: string;
};
export type LocalImageRequest = {
  operation: OperationId;
  source: { url: string; width?: number; height?: number };
  params?: OperationParams;
  targetSize?: PixelSize;
};
export type LocalImageOutput = PixelSize & {
  url: string;
  label: string;
  notice: string;
  operation: LocalImageOperationId;
  mimeType: "image/png";
  aiGenerated: false;
  sourceRect: ImageRect;
};
export type LocalImageEnvironment = {
  loadImage: (
    url: string,
  ) => Promise<{ image: CanvasImageSource; width: number; height: number }>;
  createCanvas: (width: number, height: number) => HTMLCanvasElement;
};

const localIds: LocalImageOperationId[] = [
  "crop",
  "rotate",
  "split",
  "upscale",
  "resize",
  "outpaint",
  "color-adjust",
];
export function isLocalImageOperation(
  operation: string,
  params: Record<string, unknown> = {},
): operation is LocalImageOperationId {
  return (
    localIds.includes(operation as LocalImageOperationId) &&
    !(
      (operation === "outpaint" || operation === "upscale") &&
      params.method === "ai"
    )
  );
}
const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value));
function ensureSize(size: PixelSize): void {
  if (
    ![size.width, size.height].every(
      (value) => Number.isInteger(value) && value > 0 && value <= 16384,
    )
  )
    throw new Error("图片尺寸必须为 1–16384 之间的整数。");
  if (size.width * size.height > 64 * 1024 * 1024)
    throw new Error("本地操作单张图片最多支持 6400 万像素，请减小尺寸。");
}
function finiteNumber(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number))
    throw new Error("图片操作参数不是有效数值。");
  return number;
}
function backgroundColor(value: unknown): string {
  const preset: Record<string, string> = {
    white: "#ffffff",
    black: "#000000",
    gray: "#eeeeee",
  };
  if (typeof value === "string" && value in preset) return preset[value];
  if (
    typeof value === "string" &&
    /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value)
  )
    return value;
  throw new Error("纯色背景请选择预设色或合法十六进制颜色。");
}

/** Pure geometry planner. Actual bitmap dimensions, rather than asset metadata, must be supplied. */
export function planLocalImageOperation(
  operation: LocalImageOperationId,
  sourceSize: PixelSize,
  supplied: OperationParams = {},
  targetSize?: PixelSize,
): LocalImagePlan[] {
  ensureSize(sourceSize);
  if (!isLocalImageOperation(operation, supplied))
    throw new Error("该操作需要AI模型；本地图片工具不会伪造AI处理结果。");
  const params = { ...createOperationParams(operation), ...supplied };
  const { width, height } = sourceSize;
  const full = { x: 0, y: 0, width, height };
  const frame = (
    size: PixelSize,
    sourceRect: ImageRect,
    destinationRect: ImageRect,
    label: string,
    notice: string,
    rotation: LocalImagePlan["rotation"] = 0,
    background?: string,
  ): LocalImagePlan => {
    ensureSize(size);
    return {
      ...size,
      sourceRect,
      destinationRect,
      rotation,
      label,
      notice,
      ...(background ? { background } : {}),
    };
  };
  if (operation === "color-adjust") {
    const values = ["brightness", "contrast", "saturation"].map((key) => {
      const value = finiteNumber(params[key], 100);
      if (value < 0 || value > 200)
        throw new Error("色彩参数需在 0–200% 之间。");
      return value;
    });
    return [
      {
        ...frame(
          sourceSize,
          full,
          full,
          "色彩调整",
          "已在本地调整图片色彩，原图保留；未调用AI。",
        ),
        filter: `brightness(${values[0]}%) contrast(${values[1]}%) saturate(${values[2]}%)`,
      },
    ];
  }
  if (operation === "crop") {
    const value = String(params.ratio ?? "original");
    const ratio =
      value === "original" ? width / height : parseAspectRatio(value);
    if (ratio === null) throw new Error("裁剪比例无效。");
    const cropWidth =
      width / height > ratio ? Math.max(1, Math.round(height * ratio)) : width;
    const cropHeight =
      width / height > ratio ? height : Math.max(1, Math.round(width / ratio));
    const x = Math.round(
      clamp(
        (width * clamp(finiteNumber(params.centerX, 50), 0, 100)) / 100 -
          cropWidth / 2,
        0,
        width - cropWidth,
      ),
    );
    const y = Math.round(
      clamp(
        (height * clamp(finiteNumber(params.centerY, 50), 0, 100)) / 100 -
          cropHeight / 2,
        0,
        height - cropHeight,
      ),
    );
    return [
      frame(
        { width: cropWidth, height: cropHeight },
        { x, y, width: cropWidth, height: cropHeight },
        { x: 0, y: 0, width: cropWidth, height: cropHeight },
        "裁剪结果",
        "已执行本地像素裁剪，未调用AI。",
      ),
    ];
  }
  if (operation === "rotate") {
    const degrees = finiteNumber(params.degrees, 90);
    if (![90, 180, 270].includes(degrees))
      throw new Error("旋转仅支持 90°、180° 或 270°。");
    const size =
      degrees === 180 ? sourceSize : { width: height, height: width };
    return [
      frame(
        size,
        full,
        { x: -width / 2, y: -height / 2, width, height },
        `旋转${degrees}°`,
        "已执行本地像素旋转，未调用AI。",
        degrees as 90 | 180 | 270,
      ),
    ];
  }
  if (operation === "split") {
    const match = String(params.grid ?? "2x2").match(/^([1-6])[x×]([1-6])$/);
    if (!match) throw new Error("拆分网格无效。");
    const columns = Number(match[1]),
      rows = Number(match[2]);
    if (columns * rows > 16) throw new Error("单次拆分最多输出 16 张图片。");
    if (columns > width || rows > height)
      throw new Error("原图像素不足以拆分为该网格。");
    const frames: LocalImagePlan[] = [];
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const x = Math.floor((column * width) / columns),
          y = Math.floor((row * height) / rows);
        const tileWidth = Math.floor(((column + 1) * width) / columns) - x;
        const tileHeight = Math.floor(((row + 1) * height) / rows) - y;
        const size = { width: tileWidth, height: tileHeight };
        frames.push(
          frame(
            size,
            { x, y, ...size },
            { x: 0, y: 0, ...size },
            `拆分 ${row + 1}-${column + 1}`,
            `已真实拆分为 ${columns} × ${rows} 网格，保留全部原始像素；未调用AI。`,
          ),
        );
      }
    return frames;
  }
  if (operation === "upscale") {
    const factor = finiteNumber(params.factor, 2);
    if (factor <= 1 || factor > 4)
      throw new Error("本地放大倍数必须大于1且不超过4。");
    const size = targetSize ?? {
      width: Math.round(width * factor),
      height: Math.round(height * factor),
    };
    ensureSize(size);
    if (size.width < width || size.height < height)
      throw new Error("放大目标不能小于原图；缩小请使用调整尺寸。");
    return [
      frame(
        size,
        full,
        { x: 0, y: 0, ...size },
        "本地插值放大",
        "本地插值重采样，非AI增强；不会恢复原图中不存在的细节。",
      ),
    ];
  }
  if (operation === "resize") {
    if (!targetSize) throw new Error("调整尺寸需要明确目标像素。");
    ensureSize(targetSize);
    const fit = params.fit ?? "contain";
    if (!["contain", "cover", "stretch"].includes(String(fit)))
      throw new Error("尺寸适配方式无效。");
    if (fit === "stretch")
      return [
        frame(
          targetSize,
          full,
          { x: 0, y: 0, ...targetSize },
          "调整尺寸",
          "本地插值拉伸，非AI增强；图像比例可能改变。",
        ),
      ];
    const scale =
      fit === "cover"
        ? Math.max(targetSize.width / width, targetSize.height / height)
        : Math.min(targetSize.width / width, targetSize.height / height);
    if (fit === "cover") {
      const sourceWidth = targetSize.width / scale,
        sourceHeight = targetSize.height / scale;
      return [
        frame(
          targetSize,
          {
            x: (width - sourceWidth) / 2,
            y: (height - sourceHeight) / 2,
            width: sourceWidth,
            height: sourceHeight,
          },
          { x: 0, y: 0, ...targetSize },
          "调整尺寸",
          "本地插值并居中裁切，非AI增强。",
        ),
      ];
    }
    return [
      frame(
        targetSize,
        full,
        {
          x: (targetSize.width - width * scale) / 2,
          y: (targetSize.height - height * scale) / 2,
          width: width * scale,
          height: height * scale,
        },
        "调整尺寸",
        "本地插值重采样并保留透明留边，非AI增强。",
      ),
    ];
  }
  const method = params.method ?? "transparent";
  if (!["transparent", "solid"].includes(String(method)))
    throw new Error("本地扩图仅支持透明或纯色画布。");
  const percent = finiteNumber(params.expandPercent, 50);
  if (percent < 0 || percent > 200)
    throw new Error("画布增幅需在 0–200% 之间。");
  const size = targetSize ?? {
    width: Math.round(width * (1 + percent / 100)),
    height: Math.round(height * (1 + percent / 100)),
  };
  ensureSize(size);
  if (size.width < width || size.height < height)
    throw new Error("扩展画布不能裁掉原图，请选择不小于原图的尺寸。");
  return [
    frame(
      size,
      full,
      {
        x: Math.floor((size.width - width) / 2),
        y: Math.floor((size.height - height) / 2),
        width,
        height,
      },
      method === "solid" ? "纯色扩画布" : "透明扩画布",
      "仅本地扩展画布，新增区域为透明或纯色；不是AI补画。",
      0,
      method === "solid" ? backgroundColor(params.fill) : undefined,
    ),
  ];
}

function browserEnvironment(): LocalImageEnvironment {
  if (typeof document === "undefined" || typeof Image === "undefined")
    throw new Error("本地图片操作需要浏览器 Canvas 环境。");
  return {
    loadImage: (url) =>
      new Promise((resolve, reject) => {
        const image = new Image();
        if (/^https?:\/\//i.test(url)) image.crossOrigin = "anonymous";
        image.onload = () => {
          if (image.naturalWidth && image.naturalHeight)
            resolve({
              image,
              width: image.naturalWidth,
              height: image.naturalHeight,
            });
          else reject(new Error("原图尺寸无效。"));
        };
        image.onerror = () =>
          reject(new Error("原图加载失败，或远程图片未允许跨域读取。"));
        image.src = url;
      }),
    createCanvas: (width, height) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      return canvas;
    },
  };
}

/** Produces actual PNG data URLs with HTML Canvas. No source pixels are uploaded to a model. */
export async function runLocalImageOperation(
  request: LocalImageRequest,
  environment?: LocalImageEnvironment,
): Promise<LocalImageOutput[]> {
  const params = request.params ?? {};
  if (!isLocalImageOperation(request.operation, params))
    throw new Error("该路径需要AI模型，本地工具不会生成演示图片冒充处理结果。");
  if (!request.source.url) throw new Error("请选择要处理的原图。");
  const runtime = environment ?? browserEnvironment();
  const loaded = await runtime.loadImage(request.source.url);
  const plans = planLocalImageOperation(
    request.operation,
    loaded,
    params,
    request.targetSize,
  );
  const results: LocalImageOutput[] = [];
  for (const plan of plans) {
    const canvas = runtime.createCanvas(plan.width, plan.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建本地图片画布。");
    context.clearRect(0, 0, plan.width, plan.height);
    if (plan.background) {
      context.fillStyle = plan.background;
      context.fillRect(0, 0, plan.width, plan.height);
    }
    context.imageSmoothingEnabled = params.smoothing !== "none";
    context.imageSmoothingQuality = "high";
    context.save();
    if (plan.filter) context.filter = plan.filter;
    if (plan.rotation) {
      context.translate(plan.width / 2, plan.height / 2);
      context.rotate((plan.rotation * Math.PI) / 180);
    }
    const source = plan.sourceRect,
      destination = plan.destinationRect;
    context.drawImage(
      loaded.image,
      source.x,
      source.y,
      source.width,
      source.height,
      destination.x,
      destination.y,
      destination.width,
      destination.height,
    );
    context.restore();
    let url: string;
    try {
      url = canvas.toDataURL("image/png");
    } catch {
      throw new Error(
        "无法导出PNG。远程图片可能禁止跨域读取，请先上传本地图片。",
      );
    }
    if (!url.startsWith("data:image/png"))
      throw new Error("PNG编码失败，请减小输出尺寸。");
    results.push({
      url,
      width: plan.width,
      height: plan.height,
      label: plan.label,
      notice: plan.notice,
      sourceRect: { ...plan.sourceRect },
      operation: request.operation,
      mimeType: "image/png",
      aiGenerated: false,
    });
    canvas.width = 0;
    canvas.height = 0;
  }
  return results;
}
