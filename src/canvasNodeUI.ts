import { getOperation, type OperationId } from "./canvasOperations";
import type { CanvasNodeData } from "./types";

export type PendingCanvasLink = {
  sourceId?: string;
  sourceHandle?: string | null;
  targetId?: string;
  targetHandle?: string | null;
};
export function linkNewNode(link: PendingCanvasLink, nodeId: string) {
  if (link.sourceId)
    return {
      source: link.sourceId,
      sourceHandle: link.sourceHandle ?? null,
      target: nodeId,
      targetHandle: null,
    };
  if (link.targetId)
    return {
      source: nodeId,
      sourceHandle: null,
      target: link.targetId,
      targetHandle: link.targetHandle ?? null,
    };
  return null;
}
export function nodeControls(
  operation: OperationId,
  params: Record<string, unknown> = {},
) {
  const definition = getOperation(operation);
  const local =
    definition.execution === "local" ||
    (definition.execution === "hybrid" && params.method !== "ai");
  return {
    local,
    model: !local,
    prompt:
      operation === "text-join" ||
      (!local && !["cutout", "layer-separate"].includes(operation)),
    references: definition.inputs.some((input) => input.kind === "image"),
    mask: definition.inputs.some((input) => input.kind === "mask"),
    angle: operation === "angle",
    detail: operation === "detail",
    size: definition.showSize,
    resolution: definition.showResolution,
    count: !local && ["generate", "replicate", "layout"].includes(operation),
    text: !local && !["cutout", "layer-separate"].includes(operation),
    primaryParams: definition.params
      .filter(
        (param) =>
          (operation === "detail" && param.key === "count") ||
          ![
            "count",
            "generationMode",
            "protectProduct",
            "preserveText",
            "preserveCopy",
            "preserveSize",
          ].includes(param.key),
      )
      .slice(0, 2),
  };
}
export const OUTPUT_RATIOS = [
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "4:5",
  "5:4",
  "16:9",
  "9:16",
  "21:9",
];
export function chooseOutputRatio(
  ratio: string,
  resolution: string | undefined,
) {
  return {
    sizeMode: "ratio" as const,
    ratio,
    resolution: (resolution === "1K" || resolution === "4K"
      ? resolution
      : "2K") as "1K" | "2K" | "4K",
  };
}
