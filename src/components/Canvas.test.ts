import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import type { CanvasNodeData } from "../types";
import {
  applyClickSelection,
  applyBoxSelection,
  boxHitNodeIds,
  acceptsCanvasSource,
  canConnectCards,
  disconnectGraphEdge,
  removeInputReference,
  expandImageSources,
  invalidateResults,
  reachableNodes,
  groupDescendants,
  nodeWorldPosition,
} from "./Canvas";

const node = (
  id: string,
  kind: CanvasNodeData["kind"],
  parentId?: string,
): Node<CanvasNodeData> => ({
  id,
  type: "studio",
  position: { x: 10, y: 20 },
  parentId,
  data: {
    kind,
    label: id,
    ...(["image", "result"].includes(kind)
      ? { url: `data:image/png;base64,${id}` }
      : {}),
  },
});
const edge = (source: string, target: string): Edge => ({
  id: `${source}-${target}`,
  source,
  target,
});

describe("canvas image-group inputs", () => {
  it("removes one grouped reference only for this target and preserves shared originals", () => {
    const nodes = [
      node("group", "group"),
      node("a", "image", "group"),
      node("b", "image", "group"),
      node("gen", "generate"),
      node("other", "generate"),
    ];
    const edges = [edge("group", "gen"), edge("group", "other")];
    const next = removeInputReference(nodes, edges, "gen", "a");
    expect(next.nodes.map((n) => n.id)).toEqual(nodes.map((n) => n.id));
    expect(next.edges.some((e) => e.source === "b" && e.target === "gen")).toBe(
      true,
    );
    expect(
      next.edges.some((e) => e.source === "group" && e.target === "gen"),
    ).toBe(false);
    expect(
      next.edges.some((e) => e.source === "group" && e.target === "other"),
    ).toBe(true);
    expect(edges).toHaveLength(2);
  });
  it("removes one latest generated batch reference without removing upstream outputs", () => {
    const nodes = [
      node("upstream", "generate"),
      node("a", "result"),
      node("b", "result"),
      node("gen", "generate"),
    ];
    nodes[1].data.outputBatchId = nodes[2].data.outputBatchId = "batch";
    const next = removeInputReference(
      nodes,
      [edge("upstream", "a"), edge("upstream", "b"), edge("upstream", "gen")],
      "gen",
      "a",
    );
    expect(next.edges.map((e) => [e.source, e.target])).toEqual([
      ["upstream", "a"],
      ["upstream", "b"],
      ["b", "gen"],
    ]);
  });
  it("limits source-drag menus and whole-card drops to compatible data types", () => {
    expect(
      acceptsCanvasSource(node("text", "prompt").data, {
        kind: "generate",
        label: "crop",
        operation: "crop",
      }),
    ).toBe(false);
    expect(
      acceptsCanvasSource(node("image", "image").data, {
        kind: "generate",
        label: "prompt-edit",
        operation: "prompt-edit",
      }),
    ).toBe(false);
    expect(
      acceptsCanvasSource(node("text", "prompt").data, {
        kind: "generate",
        label: "generate",
        operation: "generate",
      }),
    ).toBe(true);
    expect(
      acceptsCanvasSource(
        { kind: "generate", label: "反推", operation: "prompt-reverse" },
        { kind: "generate", label: "改写", operation: "prompt-edit" },
      ),
    ).toBe(true);
  });
  it("uses geometric hits for Shift rectangles even when React Flow has merged its old selection", () => {
    const a = {
      ...node("a", "image"),
      position: { x: 0, y: 0 },
      measured: { width: 100, height: 100 },
      selected: true,
    };
    const b = {
      ...node("b", "image"),
      position: { x: 300, y: 0 },
      measured: { width: 100, height: 100 },
      selected: true,
    };
    const hits = boxHitNodeIds([a, b], { x: 290, y: -10 }, { x: 410, y: 110 });
    expect(hits).toEqual(["b"]);
    expect(
      applyBoxSelection([a, b], ["a"], true, hits)
        .filter((node) => node.selected)
        .map((node) => node.id),
    ).toEqual(["a", "b"]);
    expect(
      applyBoxSelection([a, b], ["a", "b"], true, hits)
        .filter((node) => node.selected)
        .map((node) => node.id),
    ).toEqual(["a"]);
  });
  it("uses the rectangle as a replacement, or toggles its hits against the previous selection with Shift", () => {
    const nodes = [
      node("a", "image"),
      node("b", "image"),
      node("c", "image"),
    ].map((n) => ({ ...n, selected: ["b", "c"].includes(n.id) }));
    expect(
      applyBoxSelection(nodes, ["a", "b"], false)
        .filter((n) => n.selected)
        .map((n) => n.id),
    ).toEqual(["b", "c"]);
    expect(
      applyBoxSelection(nodes, ["a", "b"], true)
        .filter((n) => n.selected)
        .map((n) => n.id),
    ).toEqual(["a", "c"]);
  });

  it("validates whole-card drops and reconnections against group and explicit dependency cycles", () => {
    const group = node("group", "group");
    const image = node("image", "image", "group");
    const generate = node("generate", "generate");
    const output = node("output", "result");
    const nodes = [group, image, generate, output];
    const edges = [edge("group", "generate"), edge("generate", "output")];
    expect(canConnectCards(nodes, edges, "image", "generate")).toBe(true);
    expect(canConnectCards(nodes, edges, "group", "generate")).toBe(false);
    expect(canConnectCards(nodes, edges, "generate", "image")).toBe(false);
    expect(canConnectCards(nodes, edges, "image", "group")).toBe(false);
    expect(canConnectCards(nodes, edges, "generate", "generate")).toBe(false);
    expect(
      canConnectCards(nodes, edges, "group", "generate", "group-generate"),
    ).toBe(true);
    expect(canConnectCards(nodes, edges, "missing", "generate")).toBe(false);
  });
  it("disconnects only the chosen edge and keeps dependent image versions as stale history", () => {
    const input = node("input", "image");
    const generate = node("generate", "generate");
    const output = node("output", "result");
    const unrelated = node("unrelated", "result");
    const nodes = [input, generate, output, unrelated];
    const edges = [edge("input", "generate"), edge("generate", "output")];
    const updated = disconnectGraphEdge(nodes, edges, "input-generate");
    expect(updated.edges.map((e) => e.id)).toEqual(["generate-output"]);
    expect(updated.nodes).toHaveLength(4);
    expect(updated.nodes.find((n) => n.id === "output")?.data.stale).toBe(true);
    expect(
      updated.nodes.find((n) => n.id === "unrelated")?.data.stale,
    ).toBeUndefined();
    expect(nodes.find((n) => n.id === "output")?.data.stale).toBeUndefined();
  });
  it("accumulates and toggles Shift-click selection using the pre-pointer snapshot", () => {
    const a = node("a", "image");
    const b = node("b", "image");
    const c = node("c", "image");
    const first = applyClickSelection([a, b, c], "a", false);
    expect(first.filter((n) => n.selected).map((n) => n.id)).toEqual(["a"]);
    // React Flow may clear the first node during mouse-down before onNodeClick.
    const defaultSelection = first.map((n) => ({
      ...n,
      selected: n.id === "b",
    }));
    const combined = applyClickSelection(defaultSelection, "b", true, ["a"]);
    expect(combined.filter((n) => n.selected).map((n) => n.id)).toEqual([
      "a",
      "b",
    ]);
    const toggled = applyClickSelection(combined, "b", true, ["a", "b"]);
    expect(toggled.filter((n) => n.selected).map((n) => n.id)).toEqual(["a"]);
    const replaced = applyClickSelection(combined, "c", false, ["a", "b"]);
    expect(replaced.filter((n) => n.selected).map((n) => n.id)).toEqual(["c"]);
  });
  it("expands every image recursively, including collapsed descendants, rather than selecting the final image", () => {
    const group = node("group", "group");
    const nested = node("nested", "group", "group");
    const a = node("a", "image", "group");
    const b = { ...node("b", "result", "nested"), hidden: true };
    const text = node("notes", "prompt", "group");
    const outside = node("outside", "image");
    const nodes = [group, nested, a, b, text, outside];
    const images = expandImageSources(nodes, [group]);
    expect(images.map((n) => n.id).sort()).toEqual(["a", "b"]);
    expect(images).toHaveLength(2);
    expect(images.some((n) => n.id === "notes" || n.id === "outside")).toBe(
      false,
    );
  });

  it("deduplicates a picture connected both directly and through a group, while preserving other pictures", () => {
    const group = node("group", "group");
    const a = node("a", "image", "group");
    const b = node("b", "image", "group");
    expect(
      expandImageSources([group, a, b], [group, a]).map((n) => n.id),
    ).toEqual(["a", "b"]);
  });

  it("returns an empty input collection for an empty group and tolerates malformed parent cycles", () => {
    const a = node("a", "group", "b");
    const b = node("b", "group", "a");
    expect(expandImageSources([a, b], [a])).toEqual([]);
  });

  it("invalidates outputs reached through a containing group without invalidating sibling inputs or unrelated results", () => {
    const group = node("group", "group");
    const nested = node("nested", "group", "group");
    const input = node("input", "result", "nested");
    const sibling = node("sibling", "result", "group");
    const generate = node("generate", "generate");
    const output = node("output", "result");
    const unrelated = node("unrelated", "result");
    const nodes = [group, nested, input, sibling, generate, output, unrelated];
    const edges = [edge("group", "generate"), edge("generate", "output")];
    const results = invalidateResults(nodes, edges, ["input"], false);
    expect(results.find((n) => n.id === "output")?.data.stale).toBe(true);
    for (const id of ["input", "sibling", "unrelated"])
      expect(results.find((n) => n.id === id)?.data.stale).toBeUndefined();
  });

  it("retains affected group outputs when a member is removed", () => {
    const group = node("group", "group");
    const input = node("input", "image", "group");
    const output = node("output", "result");
    const nodes = [group, input, output];
    const edges = [edge("group", "output")];
    const roots = [...reachableNodes(edges, ["input"], nodes)].filter(
      (id) => id !== "input",
    );
    const results = invalidateResults(
      nodes.filter((n) => n.id !== "input"),
      edges,
      roots,
    );
    expect(results.find((n) => n.id === "output")?.data.status).toBe(
      "输入已变化 · 历史结果",
    );
  });

  it("exposes implicit child-to-group paths for cycle rejection", () => {
    const group = node("group", "group");
    const image = node("image", "image", "group");
    const generate = node("generate", "generate");
    const nodes = [group, image, generate];
    expect(
      reachableNodes([edge("group", "generate")], ["image"], nodes).has(
        "generate",
      ),
    ).toBe(true);
    expect(reachableNodes([], ["image"], nodes).has("group")).toBe(true);
  });

  it("resolves nested positions and recursively selects group descendants regardless of storage order", () => {
    const outer = node("outer", "group");
    const inner = node("inner", "group", "outer");
    const image = node("image", "image", "inner");
    const nodes = [image, inner, outer];
    expect(nodeWorldPosition(image, nodes)).toEqual({ x: 30, y: 60 });
    expect([...groupDescendants(nodes, ["outer"])].sort()).toEqual([
      "image",
      "inner",
      "outer",
    ]);
  });
});
