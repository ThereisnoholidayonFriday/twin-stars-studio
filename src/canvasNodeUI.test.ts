import { describe, expect, it } from "vitest";
import { OPERATIONS } from "./canvasOperations";
import {
  chooseOutputRatio,
  linkNewNode,
  nodeControls,
  OUTPUT_RATIOS,
} from "./canvasNodeUI";
describe("canvas input and output creation", () => {
  it("creates upstream nodes when dragging from IN, preserving the fixed target and handle", () => {
    expect(
      linkNewNode({ targetId: "generate", targetHandle: "input" }, "reference"),
    ).toEqual({
      source: "reference",
      sourceHandle: null,
      target: "generate",
      targetHandle: "input",
    });
    expect(
      linkNewNode(
        { sourceId: "group", sourceHandle: "group-output" },
        "repair",
      ),
    ).toEqual({
      source: "group",
      sourceHandle: "group-output",
      target: "repair",
      targetHandle: null,
    });
    expect(linkNewNode({}, "standalone")).toBeNull();
  });
  it("defaults aspect-ratio choices to 2K and respects an explicitly chosen resolution", () => {
    expect(chooseOutputRatio("4:3", "original")).toMatchObject({
      sizeMode: "ratio",
      ratio: "4:3",
      resolution: "2K",
    });
    expect(chooseOutputRatio("9:16", "4K").resolution).toBe("4K");
    expect(OUTPUT_RATIOS).toContain("4:5");
    expect(OUTPUT_RATIOS).toContain("16:9");
  });
  it("gives each local operation its own controls without unrelated AI settings", () => {
    for (const id of ["crop", "rotate", "split", "resize"] as const) {
      const ui = nodeControls(id);
      expect(ui.model).toBe(false);
      expect(ui.prompt).toBe(false);
      expect(ui.count).toBe(false);
      expect(ui.text).toBe(false);
      expect(ui.primaryParams.length).toBeGreaterThan(0);
    }
    expect(nodeControls("rotate").primaryParams[0].key).toBe("degrees");
    expect(nodeControls("split").primaryParams[0].key).toBe("grid");
    expect(nodeControls("repair").mask).toBe(true);
    expect(nodeControls("angle").angle).toBe(true);
    expect(
      nodeControls("detail").primaryParams.some(
        (param) => param.key === "count",
      ),
    ).toBe(true);
  });
  it("switches hybrid tools from local controls to model controls only when AI is chosen", () => {
    expect(nodeControls("outpaint", { method: "transparent" }).model).toBe(
      false,
    );
    expect(nodeControls("outpaint", { method: "ai" }).model).toBe(true);
    expect(nodeControls("generate").count).toBe(true);
    expect(nodeControls("grid").count).toBe(false);
    for (const operation of OPERATIONS)
      expect(nodeControls(operation.id).size).toBe(operation.showSize);
  });
});
