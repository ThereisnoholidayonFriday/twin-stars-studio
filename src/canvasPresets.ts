import type { ModelConfig } from "./types";
import { selectCanvasModel } from "./canvasModel";
import {
  createOperationParams,
  getOperation,
  type OperationId,
} from "./canvasOperations";
import type { GraphFragment } from "./canvasGraph";

// Removed templates and templates depending on retired nodes cannot be inserted.
// Existing projects already store their nodes and do not depend on this catalogue.
export const CANVAS_PRESETS: {
  id: string;
  name: string;
  description: string;
  operations: OperationId[];
}[] = [];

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
        modelId: selectCanvasModel(models, operation)?.id,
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
