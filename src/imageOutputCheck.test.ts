import { expect, it } from "vitest";
import { checkImageOutputs, type ImageOutputTarget } from "./imageOutputCheck";
const target: ImageOutputTarget = {
  size: { width: 2048, height: 2048 },
  count: 1,
  resolution: "2K",
  nativeTier: false,
};
it("flags the reported regression: two 1024 images instead of one 2K image", () => {
  const errors = checkImageOutputs(
    [
      { width: 1024, height: 1024 },
      { width: 1024, height: 1024 },
    ],
    target,
  );
  expect(errors).toHaveLength(3);
  expect(errors.join(" ")).toContain("要求 1 张，实际返回 2 张");
  expect(errors.join(" ")).toContain("2048 × 2048");
});
it("accepts the exact requested dimensions and count", () => {
  expect(checkImageOutputs([target.size], target)).toEqual([]);
});
it("accepts native Gemini pixel rounding but rejects resolution downgrades and wrong ratios", () => {
  const native = {
    ...target,
    nativeTier: true,
    size: { width: 2048, height: 1152 },
  };
  expect(checkImageOutputs([{ width: 2752, height: 1536 }], native)).toEqual(
    [],
  );
  expect(
    checkImageOutputs([{ width: 1376, height: 768 }], native),
  ).toHaveLength(1);
  expect(
    checkImageOutputs([{ width: 2048, height: 2048 }], native),
  ).toHaveLength(1);
});
it("does not accept a larger substituted size for an explicit pixel request", () => {
  expect(
    checkImageOutputs([{ width: 4096, height: 4096 }], target),
  ).toHaveLength(1);
});
it("checks EvoLink GPT 4K against its native pixel budget", () => {
  const native: ImageOutputTarget = {
    ...target,
    nativeTier: true,
    resolution: "4K",
    nativeBudget: 8294400,
  };
  expect(checkImageOutputs([{ width: 2880, height: 2880 }], native)).toEqual(
    [],
  );
  expect(
    checkImageOutputs([{ width: 2048, height: 2048 }], native),
  ).toHaveLength(1);
});
