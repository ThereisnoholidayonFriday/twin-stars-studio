import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
import type { CanvasGenerationSettings } from "./canvasGeneration";
import {
  alignNodes,
  captureSelection,
  layoutGraph,
  pasteFragment,
  resolveOperationSources,
  worldPosition,
  outputPosition,
  placeOutputNodes,
} from "./canvasGraph";
import { CANVAS_PRESETS, createPreset } from "./canvasPresets";

const node = (
  id: string,
  x = 0,
  y = 0,
  parentId?: string,
): Node<CanvasNodeData> => ({
  id,
  position: { x, y },
  parentId,
  data: { kind: "image", label: id },
});
const edge = (source: string, target: string): Edge => ({
  id: `${source}-${target}`,
  source,
  target,
});
const ids = () => {
  let count = 0;
  return () => `new-${++count}`;
};

describe("canvas graph editing", () => {
  it("keeps new result batches clear of existing images and one another", () => {
    const existing = {
      ...node("existing", 400, 100),
      data: { kind: "result" as const, label: "old", width: 100, height: 200 },
    };
    const outputs = ["a", "b"].map((id) => ({
      ...node(id, 400, 120),
      data: { kind: "result" as const, label: id, width: 200, height: 100 },
    }));
    const placed = placeOutputNodes(outputs, [existing]);
    expect(placed[0].position.y).toBeGreaterThan(100 + 536);
    expect(placed[1].position.y).toBeGreaterThan(placed[0].position.y + 134);
    expect(existing.position).toEqual({ x: 400, y: 100 });
    expect(placed.map((output) => output.position.x)).toEqual([400, 400]);
  });
  it("reserves unmeasured long text height for existing cards and newly imported batches", () => {
    const text = { ...node('text'), data: { kind: 'prompt' as const, label: '长文本', prompt: '一行内容\n'.repeat(100) } };
    const image = { ...node('image', 0, 350), data: { kind: 'image' as const, label: '图片', width: 100, height: 100 } };
    expect(placeOutputNodes([image], [text])[0].position.y).toBeGreaterThanOrEqual(480 + 48);
    const existing = { ...image, position: { x: 0, y: 400 } };
    expect(placeOutputNodes([text], [existing])[0].position.y).toBeGreaterThanOrEqual(400 + 470 + 48);
    const batch = placeOutputNodes([text, { ...text, id: 'text-2', position: { x: 0, y: 300 } }], []);
    expect(batch[1].position.y).toBeGreaterThanOrEqual(batch[0].position.y + 480 + 48);
    expect(text.position).toEqual({ x: 0, y: 0 });
    // Once the actual card is measured, short text need not reserve a full page.
    expect(placeOutputNodes([image], [{ ...text, measured: { width: 340, height: 210 } }])[0].position).toEqual(image.position);
  });
  it("places processing results below a function with a downstream consumer", () => {
    const source = {
      ...node("s", 100, 200),
      measured: { width: 340, height: 300 },
    };
    const consumer = {
      ...node("next", 540, 200),
      data: { kind: "generate" as const, label: "next" },
    };
    expect(
      outputPosition(source, [source, consumer], [edge("s", "next")]),
    ).toEqual({ x: 100, y: 580 });
    expect(outputPosition(source, [source], [])).toEqual({ x: 540, y: 200 });
  });
  it("arranges selected group children without moving their parent or unrelated siblings", () => {
    const nodes = [
      node("g", 100, 200),
      node("a", 10, 20, "g"),
      node("b", 10, 25, "g"),
      node("c", 500, 0, "g"),
    ];
    const result = layoutGraph(nodes, [edge("a", "b")], ["a", "b"]);
    expect(result[0]).toEqual(nodes[0]);
    expect(result[3]).toEqual(nodes[3]);
    expect(result[2].position.x).toBeGreaterThan(result[1].position.x);
    expect(result[1].parentId).toBe("g");
  });
  it("copies a whole collapsed group with internal edges, detaching all external wires", () => {
    const group = {
      ...node("g", 100, 200),
      data: { kind: "group" as const, label: "group", collapsed: true },
    };
    const a = { ...node("a", 20, 30, "g"), hidden: true },
      b = node("b", 200, 30, "g"),
      outside = node("outside");
    b.data.primaryReferenceId = "a";
    b.data.inputImageIds = ["a", "outside"];
    const fragment = captureSelection(
      [a, group, b, outside],
      [edge("a", "b"), edge("b", "outside")],
      ["g"],
    );
    const pasted = pasteFragment(fragment, { x: 60, y: 60 }, ids());
    expect(pasted.nodes).toHaveLength(3);
    expect(pasted.nodes[0].data.kind).toBe("group");
    expect(pasted.nodes[0].position).toEqual({ x: 160, y: 260 });
    const copyA = pasted.nodes.find((item) => item.data.label === "a")!;
    const copyB = pasted.nodes.find((item) => item.data.label === "b")!;
    expect(copyA.parentId).toBe(pasted.nodes[0].id);
    expect(copyA.hidden).toBe(true);
    expect(copyA.position).toEqual(a.position);
    expect(copyB.data.primaryReferenceId).toBe(copyA.id);
    expect(copyB.data.inputImageIds).toEqual([copyA.id]);
    expect(pasted.edges).toHaveLength(1);
    expect(pasted.edges[0]).toMatchObject({
      source: copyA.id,
      target: copyB.id,
    });
    expect(b.data.primaryReferenceId).toBe("a");
  });
  it("copies an individual group child at its world position and makes it visible", () => {
    const group = node("g", 100, 200),
      child = { ...node("a", 20, 30, "g"), hidden: true };
    const [copy] = pasteFragment(
      captureSelection([group, child], [], ["a"]),
      { x: 50, y: 50 },
      ids(),
    ).nodes;
    expect(copy.parentId).toBeUndefined();
    expect(copy.hidden).toBe(false);
    expect(copy.position).toEqual({ x: 170, y: 280 });
  });
  it("remaps copied replay inputs and masks while preserving asset identities and external history", () => {
    const source = node('source'), op = node('op'), result = node('result');
    op.data.selectionMaskSourceId = source.id;
    op.data.selectionMask = 'data:mask';
    op.data.params = { sourceAssetId: source.id, targetAssetId: 'asset-outside', intensity: 80 };
    const settings: CanvasGenerationSettings = {
      operation: 'repair', count: 1, params: { sourceAssetId: source.id },
      references: [{ nodeId: source.id, assetId: 'source-asset', role: 'source' }, { nodeId: 'external', assetId: 'external-asset', role: 'reference' }],
      visualInputs: { selectionMaskSourceId: source.id, selectionMask: 'data:mask' },
    };
    result.data.generationSettings = settings;
    const pasted = pasteFragment({ nodes: [source, op, result], edges: [edge('source', 'op'), edge('op', 'result')] }, undefined, ids());
    const copySource = pasted.nodes[0], copyOp = pasted.nodes[1], copySettings = pasted.nodes[2].data.generationSettings as CanvasGenerationSettings;
    expect(copyOp.data.selectionMaskSourceId).toBe(copySource.id);
    expect(copyOp.data.selectionMask).toBe('data:mask');
    expect(copyOp.data.params).toEqual({ sourceAssetId: copySource.id, targetAssetId: 'asset-outside', intensity: 80 });
    expect(copySettings.references).toEqual([{ nodeId: copySource.id, assetId: 'source-asset', role: 'source' }, { nodeId: 'external', assetId: 'external-asset', role: 'reference' }]);
    expect(copySettings.visualInputs).toEqual({ selectionMaskSourceId: copySource.id, selectionMask: 'data:mask' });
    expect(copySettings.params.sourceAssetId).toBe(copySource.id);
    expect(settings.references?.[0].nodeId).toBe(source.id);
    expect(op.data.selectionMaskSourceId).toBe(source.id);
    // A copied task without its mask source must still reject replacing that source.
    expect(pasteFragment({ nodes: [op], edges: [] }, undefined, ids()).nodes[0].data.selectionMaskSourceId).toBe(source.id);
  });
  it("lays out dependencies left to right and keeps group contents stable", () => {
    const a = node("a", 500, 40),
      group = {
        ...node("g", 0, 0),
        data: { kind: "group" as const, label: "g" },
      },
      child = node("c", 20, 50, "g"),
      b = node("b", -200, 0);
    const laid = layoutGraph(
      [a, group, child, b],
      [edge("c", "a"), edge("a", "b")],
    );
    expect(laid[1].position.x).toBeLessThan(laid[0].position.x);
    expect(laid[0].position.x).toBeLessThan(laid[3].position.x);
    expect(laid[2].position).toEqual(child.position);
    expect(laid[0].position.x - laid[1].position.x).toBeGreaterThanOrEqual(650);
  });
  it("leaves unselected root nodes untouched when arranging a selection", () => {
    const nodes = [node("a", 50, 20), node("b", 40, 25), node("c", 900, 800)];
    expect(layoutGraph(nodes, [edge("a", "b")], ["a", "b"])[2]).toEqual(
      nodes[2],
    );
    expect(
      layoutGraph(nodes, [edge("a", "b"), edge("b", "a")]).every((item) =>
        Number.isFinite(item.position.x),
      ),
    ).toBe(true);
  });
  it("aligns world coordinates across different parents without moving descendants twice", () => {
    const group = node("g", 100, 200),
      child = node("c", 20, 30, "g"),
      outside = node("o", 0, 0);
    const aligned = alignNodes(
      [group, child, outside],
      ["g", "c", "o"],
      "left",
    );
    expect(aligned[0].position.x).toBe(0);
    expect(aligned[1].position).toEqual(child.position);
    const childrenAligned = alignNodes(
      [group, child, outside],
      ["c", "o"],
      "top",
    );
    expect(worldPosition(childrenAligned[1], childrenAligned).y).toBe(0);
    expect(childrenAligned[0]).toEqual(group);
  });
});

describe("connected function outputs", () => {
  it("passes the latest complete batch without mixing prior runs or other consumer nodes", () => {
    const op = {
      ...node("op"),
      data: { kind: "generate" as const, label: "op" },
    };
    const result = (id: string, batch: string) => ({
      ...node(id),
      data: { kind: "result" as const, label: id, outputBatchId: batch },
    });
    const nodes: Node<CanvasNodeData>[] = [
      op,
      result("old", "old"),
      result("r1", "new"),
      result("r2", "new"),
      node("next"),
    ];
    const edges = [
      edge("op", "old"),
      edge("op", "next"),
      edge("op", "r1"),
      edge("op", "r2"),
    ];
    expect(
      resolveOperationSources(nodes, edges, "next").map((item) => item.id),
    ).toEqual(["r1", "r2"]);
    nodes[3].data.stale = true;
    nodes[2].data.stale = true;
    expect(resolveOperationSources(nodes, edges, "next")).toEqual([]);
  });
  it("never passes an unexecuted function as a source image", () => {
    const nodes = [
      { ...node("op"), data: { kind: "generate" as const, label: "op" } },
      node("next"),
    ];
    expect(
      resolveOperationSources(nodes, [edge("op", "next")], "next"),
    ).toEqual([]);
    expect(
      resolveOperationSources(
        [node("image"), node("next")],
        [edge("image", "next")],
        "next",
      )[0].id,
    ).toBe("image");
  });
  it("restores legacy single outputs while not falling back to older output if latest is stale", () => {
    const nodes = [
      { ...node("op"), data: { kind: "generate" as const, label: "op" } },
      { ...node("old"), data: { kind: "result" as const, label: "old" } },
      {
        ...node("new"),
        data: { kind: "result" as const, label: "new", stale: true },
      },
      node("next"),
    ];
    const edges = [edge("op", "old"), edge("op", "new"), edge("op", "next")];
    expect(resolveOperationSources(nodes, edges, "next")).toEqual([]);
    nodes[2].data.stale = false;
    expect(resolveOperationSources(nodes, edges, "next")[0].id).toBe("new");
  });
});

describe("retired workflows", () => {
  it("does not insert removed templates or templates depending on retired operations", () => {
    expect(CANVAS_PRESETS).toEqual([]);
    for (const id of [
      "formats",
      "reference",
      "batch-prepare",
      "prepare",
      "missing",
    ])
      expect(createPreset(id, { x: 10, y: 20 }, [], "image", ids())).toEqual({
        nodes: [],
        edges: [],
      });
  });
});
