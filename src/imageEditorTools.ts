import type { Layer as PhotoshopLayer, PixelData, Psd } from "ag-psd";
import type { EditorLayer } from "./types";
import type { OperationId, OperationParams } from "./canvasOperations";

export type EditorAction =
  "quick" | "cutout" | "split" | "color" | "text" | "erase" | "upscale";
export const editorActionLabels: Record<EditorAction, string> = {
  quick: "快捷编辑",
  cutout: "去背景",
  split: "拆分图层",
  color: "调色",
  text: "改文字",
  erase: "智能消除",
  upscale: "变清晰",
};

export function createBlankEditorLayer(
  width: number,
  height: number,
): EditorLayer {
  return {
    id: crypto.randomUUID(),
    type: "blank",
    name: "空白图层",
    x: 0,
    y: 0,
    width,
    height,
    visible: true,
  };
}

/** Account for layer buffers plus composite, scratch canvas and encoder working data. */
export function assertEditorExportBudget(
  width: number,
  height: number,
  layers: EditorLayer[],
  bounds?: Map<string, { width: number; height: number }>,
) {
  if (
    ![width, height].every(
      (value) => Number.isInteger(value) && value > 0 && value <= 16384,
    )
  )
    throw new Error("画布尺寸无效或过大，无法导出源文件。");
  const rasterCount = layers.filter((layer) => layer.type !== "blank").length;
  const layerPixels = bounds ? layers.filter(layer => layer.type !== 'blank').reduce((sum, layer) => {
    const box = bounds.get(layer.id);
    if (!box || ![box.width, box.height].every(value => Number.isInteger(value) && value > 0 && value <= 32768)) throw new Error('图层边界无效或过大，无法导出源文件。');
    return sum + box.width * box.height;
  }, 0) : width * height * rasterCount;
  const estimate = (layerPixels * 2 + width * height * 4) * 4;
  if (estimate > 512 * 1024 * 1024)
    throw new Error(
      "当前图层导出预计需要超过 512 MB 像素缓冲，请减少图层或画布尺寸后导出。",
    );
  return estimate;
}

/** Explicit requests always use a real edit operation, including a mask for erasing. */
export function editorActionRequest(
  action: EditorAction,
  values: {
    prompt?: string;
    oldText?: string;
    newText?: string;
    semantic?: boolean;
    extractText?: boolean;
    repairOcclusion?: boolean;
  } = {},
): { operation: OperationId; prompt: string; params: OperationParams } {
  if (action === "quick") {
    if (!values.prompt?.trim()) throw new Error("请填写需要修改的内容。");
    return {
      operation: "repair",
      prompt: values.prompt.trim(),
      params: { repairScope: "image", preserveText: true },
    };
  }
  if (action === "text") {
    if (!values.oldText?.trim() || !values.newText?.trim())
      throw new Error("请填写原文字与替换文字。");
    return {
      operation: "repair",
      prompt: `只修改图中明确匹配的文字：将 ${JSON.stringify(values.oldText)} 替换为 ${JSON.stringify(values.newText)}。保持原字体风格、颜色、位置和排版，其他内容不变。不要添加文字框或说明。`,
      params: { repairScope: "image", preserveText: false },
    };
  }
  if (action === "erase")
    return {
      operation: "repair",
      prompt:
        "移除白色选区中的物体或文字，用周围背景自然填补，边缘无痕。黑色区域保持原始像素。",
      params: { repairScope: "selection", preserveText: false },
    };
  if (action === "cutout")
    return {
      operation: "cutout",
      prompt: "精确保留前景主体，移除背景。",
      params: { edgeSoftness: 1 },
    };
  if (action === "split")
    return {
      operation: "layer-separate",
      prompt: "拆分可单独编辑的图层。",
      params: {
        layerMode: values.semantic ? "semantic" : "subject",
        extractText: !!values.extractText,
        repairOcclusion: !!values.repairOcclusion,
      },
    };
  if (action === "upscale")
    return {
      operation: "upscale",
      prompt: "增强真实细节与清晰度，保留文字、主体结构与颜色。",
      params: { method: "ai", factor: "2" },
    };
  return { operation: "color-adjust", prompt: "", params: {} };
}

export function buildEditorPhotoshopDocument(
  layers: EditorLayer[],
  pixels: Map<string, PixelData>,
  composite: PixelData,
  bounds?: Map<string, { left: number; top: number }>,
): Psd {
  const children: PhotoshopLayer[] = layers.map((layer) => {
    const item: PhotoshopLayer = {
      name: layer.name,
      hidden: !layer.visible || layer.type === "mask",
      left: bounds?.get(layer.id)?.left ?? 0,
      top: bounds?.get(layer.id)?.top ?? 0,
    };
    if (layer.type !== "blank") {
      const data = pixels.get(layer.id);
      if (!data)
        throw new Error(`图层「${layer.name}」像素未准备好，未导出文件。`);
      item.imageData = data;
    }
    if (layer.type === "text") {
      const angle = ((layer.rotation || 0) * Math.PI) / 180;
      const color =
        /^#([a-f\d]{6})$/i.exec(layer.fill || "#24272b")?.[1] || "24272b";
      const fontSize = layer.fontSize || 32;
      item.text = {
        text: layer.text || "",
        transform: [
          Math.cos(angle),
          Math.sin(angle),
          -Math.sin(angle),
          Math.cos(angle),
          layer.x,
          layer.y,
        ],
        shapeType: "box",
        boxBounds: [
          0,
          0,
          layer.width || 100,
          layer.height ||
            Math.max(
              fontSize * 1.2,
              (layer.text || "").split("\n").length * fontSize * 1.2,
            ),
        ],
        style: {
          font: { name: "ArialMT" },
          fontSize,
          fillColor: {
            r: parseInt(color.slice(0, 2), 16),
            g: parseInt(color.slice(2, 4), 16),
            b: parseInt(color.slice(4, 6), 16),
          },
        },
      };
    }
    return item;
  });
  return {
    width: composite.width,
    height: composite.height,
    imageData: composite,
    children,
  };
}

export function downloadEditorBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
