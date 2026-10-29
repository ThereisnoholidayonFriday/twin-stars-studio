import type { ModelConfig } from "./types";
import {
  createOperationParams,
  getOperation,
  supportsOperationModel,
  type OperationId,
} from "./canvasOperations";
import type { GraphFragment } from "./canvasGraph";

export const CANVAS_PRESETS = [
  {
    id: "batch-prepare",
    name: "批量图片处理",
    description: "图片收集 → 色彩调整 → 调整尺寸 → 图片筛选",
    operations: [
      "image-collect",
      "color-adjust",
      "resize",
      "image-select",
    ] as OperationId[],
  },
  {
    id: "formats",
    name: "多尺寸出图",
    description: "原图 → 方形裁剪 / 竖版裁剪 / 横版裁剪",
    operations: ["crop", "crop", "crop"] as OperationId[],
  },
  {
    id: "prepare",
    name: "图片预处理",
    description: "原图 → 色彩调整 → 调整尺寸",
    operations: ["color-adjust", "resize"] as OperationId[],
  },
  {
    id: "reference",
    name: "参考图创作",
    description: "参考图 → 提示词反推 → 图片生成",
    operations: ["prompt-reverse", "generate"] as OperationId[],
  },
] as const;

export function createPreset(
  id: string,
  position: { x: number; y: number },
  models: ModelConfig[],
  sourceId?: string,
  makeId: () => string = () => crypto.randomUUID(),
): GraphFragment {
  const preset = CANVAS_PRESETS.find((item) => item.id === id);
  if (!preset) return { nodes: [], edges: [] };
  const nodes: GraphFragment["nodes"] = [],
    edges: GraphFragment["edges"] = [];
  let previous = sourceId;
  if (!previous) {
    previous = makeId();
    nodes.push({
      id: previous,
      type: "studio",
      position,
      data: { kind: "image", label: "上传原图" },
    });
  }
  const root = previous;
  preset.operations.forEach((operation, index) => {
    const definition = getOperation(operation),
      nodeId = makeId();
    const parallel = id === "formats";
    const ratio = ["1:1", "3:4", "16:9"][index];
    nodes.push({
      id: nodeId,
      type: "studio",
      selected: true,
      position: {
        x: position.x + 440 * (parallel ? 1 : index + 1),
        y: position.y + (parallel ? index * 390 : 0),
      },
      data: {
        kind: "generate",
        label: parallel ? `${definition.label} · ${ratio}` : definition.label,
        operation,
        params: {
          ...createOperationParams(operation),
          ...(parallel ? { ratio } : {}),
        },
        resolution: "2K",
        outputSizeMode: "auto",
        modelId: models.find((model) =>
          supportsOperationModel(operation, model.capabilities),
        )?.id,
      },
    });
    edges.push({
      id: makeId(),
      source: parallel ? root : previous!,
      target: nodeId,
      type: "default",
    });
    previous = nodeId;
  });
  return { nodes, edges };
}
