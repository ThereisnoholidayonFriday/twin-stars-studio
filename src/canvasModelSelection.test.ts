import { expect, it } from "vitest";
import { canvasModelSelectionIssue } from "./canvasModelSelection";
import type { ModelConfig } from "./types";
const model: ModelConfig = {
  id: "multi", name: "Multi", provider: "custom", baseUrl: "https://example.test/v1", modelId: "multi",
  capabilities: ["text", "vision", "image", "edit", "mask"], category: "image", status: "unverified", concurrency: 1,
};
it("keeps a multi-capability model available for text, vision and image operations", () => {
  for (const operation of ["prompt-edit", "prompt-reverse", "angle-reference", "detail", "generate", "migrate", "angle"] as const)
    expect(canvasModelSelectionIssue(model, operation, {})).toBe("");
});
it("explains absent required capabilities independently of legacy categories", () => {
  expect(canvasModelSelectionIssue({ ...model, capabilities: ["image"] }, "prompt-reverse", {})).toContain("看图");
  expect(canvasModelSelectionIssue({ ...model, category: "reasoning", capabilities: ["text"] }, "generate", {})).toContain("图片生成");
  expect(canvasModelSelectionIssue({ ...model, capabilities: ["image"] }, "migrate", {})).toContain("参考图编辑");
});
