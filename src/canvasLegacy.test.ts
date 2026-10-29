import { expect, it } from "vitest";
import { isLegacyCanvasPreview } from "./canvasLegacy";
it("flags legacy demo results, without treating sample source photos or real outputs as demo generations", () => {
  expect(
    isLegacyCanvasPreview({ kind: "result", label: "旧图", demo: true }),
  ).toBe(true);
  expect(isLegacyCanvasPreview({ kind: "result", label: "演示结果" })).toBe(
    true,
  );
  expect(isLegacyCanvasPreview({ kind: "image", label: "样例原图" })).toBe(
    false,
  );
  expect(
    isLegacyCanvasPreview({
      kind: "result",
      label: "模型输出",
      generatedByModelId: "real",
    }),
  ).toBe(false);
});
