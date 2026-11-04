import type { Asset, CanvasNodeData } from "./types";
export function isLegacyCanvasPreview(data: CanvasNodeData, asset?: Asset) {
  return (
    data.kind === "result" &&
    (data.demo === true ||
      asset?.origin === "demo" ||
      /演示结果|演示预览/.test(data.label))
  );
}
