import { describe, expect, it } from "vitest";
import {
  OPERATIONS,
  AVAILABLE_OPERATIONS,
  CANVAS_NODE_OPERATIONS,
  SIDEBAR_IMAGE_OPERATIONS,
  isAvailableOperation,
  createDemoOperationResult,
  createOperationParams,
  getOperation,
  inferOperation,
  normalizeOperationParams,
  operationNeedsModel,
  resolveOperationSize,
  supportsOperationModel,
} from "./canvasOperations";

describe("canvas operation identity and capability routing", () => {
  it("moves image tools into the sidebar without breaking saved operation identities", () => {
    const palette = CANVAS_NODE_OPERATIONS.map(operation => operation.id);
    expect(palette).toEqual(expect.arrayContaining(["generate", "render", "replicate", "angle", "detail", "text-join"]));
    for (const id of ["prompt-reverse", "prompt-edit", "angle-reference", "resize", ...SIDEBAR_IMAGE_OPERATIONS.map(operation => operation.id)]) {
      expect(palette).not.toContain(id);
      expect(isAvailableOperation(id)).toBe(true);
      expect(getOperation(id).id).toBe(id);
    }
    expect(SIDEBAR_IMAGE_OPERATIONS.map(operation => operation.id)).toContain("repair");
  });
  it("retains detail page controls and angle references in executable parameters", () => {
    expect(normalizeOperationParams("detail", { productName: "红光理疗垫", copyLanguage: "en", copyStyle: "none", modelPresence: "without", fontStyle: "serif", layoutRhythm: "consistent" })).toMatchObject({ productName: "红光理疗垫", copyLanguage: "en", copyStyle: "none", modelPresence: "without", fontStyle: "serif", layoutRhythm: "consistent" });
    expect(normalizeOperationParams("render", { renderView: "left", rotation: 45, tilt: 20 })).toMatchObject({ renderView: "left", rotation: 45, tilt: 20 });
    expect(getOperation("replicate").inputs).toContainEqual(expect.objectContaining({ key: "angle", kind: "image", required: false }));
  });
  it("preserves a new operation identity after the user renames a node", () => {
    expect(inferOperation({ operation: "repair", label: "一键复刻" })).toBe(
      "repair",
    );
    expect(inferOperation({ label: "产品迁移 · 沙发", kind: "generate" })).toBe(
      "migrate",
    );
    expect(inferOperation({ kind: "detail", label: "夏日活动" })).toBe(
      "detail",
    );
    expect(getOperation(undefined).id).toBe("generate");
    expect(getOperation("__proto__").id).toBe("generate");
  });
  it("does not offer text-only models for image reverse prompting or generation", () => {
    expect(supportsOperationModel("prompt-reverse", ["text"])).toBe(false);
    expect(supportsOperationModel("prompt-reverse", ["vision", "text"])).toBe(
      true,
    );
    expect(supportsOperationModel("repair", ["image"])).toBe(false);
    expect(supportsOperationModel("repair", ["edit"])).toBe(true);
    expect(supportsOperationModel("generate", ["text"])).toBe(false);
    expect(operationNeedsModel("upscale")).toBe(false);
    expect(operationNeedsModel("upscale", { method: "ai" })).toBe(true);
  });
  it("keeps source and text actions free of irrelevant output size controls", () => {
    for (const id of [
      "prompt-reverse",
      "prompt-edit",
      "repair",
      "retouch",
      "crop",
      "rotate",
      "split",
      "cutout",
      "layer-separate",
    ]) {
      expect(getOperation(id).showSize, id).toBe(false);
      expect(getOperation(id).showResolution, id).toBe(false);
    }
    expect(new Set(OPERATIONS.map((operation) => operation.id)).size).toBe(
      OPERATIONS.length,
    );
    for (const operation of OPERATIONS) {
      expect(
        new Set(operation.params.map((parameter) => parameter.key)).size,
        operation.id,
      ).toBe(operation.params.length);
      expect(
        normalizeOperationParams(
          operation.id,
          createOperationParams(operation.id),
        ),
      ).toEqual(createOperationParams(operation.id));
    }
  });
  it("validates operation parameters while preserving explicit input roles", () => {
    expect(
      normalizeOperationParams("compose", {
        productAssetId: "product-1",
        backgroundAssetId: "scene-2",
        positionX: 500,
        positionY: NaN,
        protectProduct: "false",
        injected: true,
      }),
    ).toMatchObject({
      productAssetId: "product-1",
      backgroundAssetId: "scene-2",
      positionX: 100,
      positionY: 50,
      protectProduct: true,
    });
    expect(
      normalizeOperationParams("compose", { injected: true }),
    ).not.toHaveProperty("injected");
    expect(normalizeOperationParams("rotate", { degrees: "45" }).degrees).toBe(
      "90",
    );
  });
  it("AI demonstrations return only honest metadata without invented image or text results", () => {
    const result = createDemoOperationResult("cutout");
    expect(result).toMatchObject({
      modelCalled: false,
      status: "awaiting-provider",
      kind: "demo",
      operation: "cutout",
    });
    expect(result).not.toHaveProperty("url");
    expect(result.message).toContain("尚未调用模型");
  });
});

describe("explicit pixel, Auto and resolution sizing", () => {
  it("combines a square ratio with each supported long-edge tier", () => {
    expect(
      resolveOperationSize({
        sizeMode: "ratio",
        ratio: "1:1",
        resolution: "2K",
      }),
    ).toMatchObject({ width: 2048, height: 2048, conflict: false });
    expect(
      resolveOperationSize({
        sizeMode: "ratio",
        ratio: "1:1",
        resolution: "4K",
      }),
    ).toMatchObject({ width: 4096, height: 4096 });
    expect(
      resolveOperationSize({
        sizeMode: "ratio",
        ratio: "16:9",
        resolution: "1K",
      }),
    ).toMatchObject({ width: 1024, height: 576 });
  });
  it("keeps custom pixels exact and uses prompt pixel proportions at the selected tier in Auto", () => {
    expect(
      resolveOperationSize({
        sizeMode: "custom",
        width: 1500,
        height: 1100,
        resolution: "4K",
      }),
    ).toMatchObject({
      width: 1500,
      height: 1100,
      source: "custom",
      conflict: false,
    });
    expect(
      resolveOperationSize({
        sizeMode: "auto",
        prompt: "海报输出 1200 × 1600 px，保留产品",
        resolution: "2K",
        reference: { width: 3000, height: 2000 },
      }),
    ).toMatchObject({ width: 1536, height: 2048, source: "prompt-pixels" });
  });
  it("keeps explicit original size and defaults Auto to the 2K tier", () => {
    expect(
      resolveOperationSize({
        sizeMode: "original",
        reference: { width: 3001, height: 1999 },
        resolution: "2K",
      }),
    ).toMatchObject({
      width: 3001,
      height: 1999,
      source: "original",
      conflict: false,
    });
    expect(
      resolveOperationSize({
        sizeMode: "auto",
        reference: { width: 801, height: 1200 },
      }),
    ).toMatchObject({ width: 1367, height: 2048, source: "reference" });
    expect(resolveOperationSize({ sizeMode: "original" }).conflict).toBe(true);
  });
  it("understands prompt ratios and blocks ambiguous or invalid output sizes", () => {
    expect(
      resolveOperationSize({
        sizeMode: "auto",
        prompt: "画幅 4:5",
        resolution: "2K",
      }),
    ).toMatchObject({
      width: 1638,
      height: 2048,
      source: "prompt-ratio",
      conflict: false,
    });
    expect(
      resolveOperationSize({
        sizeMode: "auto",
        prompt: "1:1 方图",
        resolution: "2K",
      }),
    ).toMatchObject({ width: 2048, height: 2048 });
    expect(
      resolveOperationSize({
        sizeMode: "auto",
        prompt: "输出1200x800，也可以2400x1600",
      }).conflict,
    ).toBe(false);
    expect(
      resolveOperationSize({ sizeMode: "ratio", ratio: "1:0" }).conflict,
    ).toBe(true);
    expect(
      resolveOperationSize({ sizeMode: "auto", prompt: "画幅1:1，比例4:5" })
        .conflict,
    ).toBe(true);
    expect(
      resolveOperationSize({ sizeMode: "custom", width: 0, height: 100 })
        .conflict,
    ).toBe(true);
  });
});

describe("available node catalogue", () => {
  it("retires nine creation entries without losing saved node identities and parameters", () => {
    const retired = [
      "image-collect",
      "image-select",
      "color-adjust",
      "upscale",
      "crop",
      "rotate",
      "split",
      "layer-separate",
      "grid",
    ] as const;
    expect(AVAILABLE_OPERATIONS).toHaveLength(18);
    expect(isAvailableOperation("render")).toBe(true);
    for (const id of retired) {
      expect(isAvailableOperation(id)).toBe(false);
      expect(getOperation(id).id).toBe(id);
      expect(inferOperation({ operation: id, label: "自定义旧节点" })).toBe(id);
      expect(normalizeOperationParams(id, createOperationParams(id))).toEqual(
        createOperationParams(id),
      );
    }
    for (const id of [
      "generate",
      "resize",
      "text-join",
      "detail",
      "layout",
      "cutout",
    ])
      expect(isAvailableOperation(id)).toBe(true);
  });
});
