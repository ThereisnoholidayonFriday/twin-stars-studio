import { expect, it } from "vitest";
import {
  inferModelCapabilities,
  modelChoices,
} from "../src/workflow/model-capabilities";
it("keeps manual IDs selected across a partial model list refresh without changing the provider list", () => {
  const list = [{ id: "glm-5", name: "glm-5" }];
  const choices = modelChoices(list, " glm-ocr ");
  expect(choices.find((v) => v.id === "glm-ocr")?.name).toContain("手动填写");
  expect(list).toEqual([{ id: "glm-5", name: "glm-5" }]);
  expect(modelChoices(choices, "glm-ocr")).toHaveLength(2);
  expect(modelChoices(list, "glm-5")).toBe(list);
});
it("distinguishes OCR, multimodal chat, and native image models", () => {
  expect(inferModelCapabilities("glm-ocr")).toEqual(["ocr"]);
  expect(inferModelCapabilities("gpt-6.2-astra")).toEqual(["text", "vision"]);
  expect(inferModelCapabilities("gpt-image-2.5-sunburst")).toEqual([
    "image",
    "edit",
  ]);
});
