import { describe, expect, it, vi } from "vitest";
import { applyNodeChanges, type Edge, type Node } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
import { canvasSnapshot, createCanvasRenderer } from "./canvasRendering";
import { resolveOperationSources } from "./canvasGraph";
import { expandImageSources } from "./components/Canvas";

const node = (
  id: string,
  kind: CanvasNodeData["kind"] = "image",
): Node<CanvasNodeData> => ({
  id,
  position: { x: 0, y: 0 },
  data: {
    kind,
    label: id,
    ...(kind === "image" ? { url: `data:image/png;base64,${id}` } : {}),
  },
});
function fixture(
  nodes = [node("image"), node("generate", "generate")],
  edges: Edge[] = [],
) {
  const options = {
    nodes,
    edges,
    assets: [],
    runStates: {} as Record<string, string>,
    connectionTargetId: null as string | null,
    getInputs: vi.fn((target: Node<CanvasNodeData>) => ({
      imageNodes: expandImageSources(
        options.nodes,
        resolveOperationSources(options.nodes, options.edges, target.id),
      ),
      pendingSources: [] as Node<CanvasNodeData>[],
    })),
    groupImages: (group: Node<CanvasNodeData>) =>
      expandImageSources(options.nodes, [group]),
  };
  const render = createCanvasRenderer();
  return { options, render: () => render({ ...options }) };
}
describe("canvas render cache", () => {
  it("does no input resolution on a 300-node drag and preserves the other 299 cards", () => {
    const { options, render } = fixture(
      Array.from({ length: 300 }, (_, i) => node(String(i))),
    );
    const first = render();
    options.getInputs.mockClear();
    for (let frame = 1; frame <= 60; frame++) {
      options.nodes = applyNodeChanges(
        [
          {
            id: "0",
            type: "position",
            position: { x: frame, y: frame },
            dragging: true,
          },
        ],
        options.nodes,
      );
      const next = render();
      expect(next[0].position.x).toBe(frame);
      expect(next[0].data).toBe(first[0].data);
      expect(next.slice(1).every((n, i) => n === first[i + 1])).toBe(true);
    }
    expect(options.getInputs).not.toHaveBeenCalled();
  });
  it("reuses the array for unrelated renders and updates selection controls without recalculating inputs", () => {
    const { options, render } = fixture();
    const first = render();
    expect(render()).toBe(first);
    options.getInputs.mockClear();
    options.nodes = options.nodes.map((n) => ({ ...n, selected: true }));
    expect(render().every((n) => n.selected && !n.data.showActions)).toBe(true);
    expect(options.getInputs).not.toHaveBeenCalled();
    options.connectionTargetId = "image";
    expect(render()[0].className).toContain("canvas-connection-target");
  });
  it("refreshes downstream previews on edits and disconnects while preserving unrelated cards", () => {
    const { options, render } = fixture(
      [node("image"), node("generate", "generate"), node("other")],
      [{ id: "e", source: "image", target: "generate" }],
    );
    const first = render();
    expect(first[1].data.inputPreviews).toMatchObject([{ id: "image" }]);
    options.nodes = options.nodes.map((n) =>
      n.id === "image" ? { ...n, data: { ...n.data, url: "changed" } } : n,
    );
    const next = render();
    expect(next[1].data.inputPreviews).toMatchObject([{ url: "changed" }]);
    expect(next[2]).toBe(first[2]);
    options.edges = [];
    expect(render()[1].data.inputPreviews).toEqual([]);
  });
  it("refreshes group membership, parent ordering, batch results and run status", () => {
    const child = { ...node("child"), parentId: "group" };
    const result = {
      ...node("result", "result"),
      data: {
        ...node("result", "result").data,
        url: "result",
        outputBatchId: "batch",
      },
    };
    const { options, render } = fixture(
      [
        child,
        node("group", "group"),
        node("gen", "generate"),
        result,
        node("next", "generate"),
      ],
      [
        { id: "out", source: "gen", target: "result" },
        { id: "next", source: "gen", target: "next" },
      ],
    );
    const first = render();
    expect(first[0].id).toBe("group");
    expect(first[0].data.imageCount).toBe(1);
    expect(
      first.find((n) => n.id === "next")?.data.inputPreviews,
    ).toMatchObject([{ id: "result" }]);
    options.nodes = options.nodes.map((n) =>
      n.id === "child"
        ? { ...n, parentId: undefined }
        : n.id === "result"
          ? { ...n, data: { ...n.data, stale: true } }
          : n,
    );
    options.runStates = { gen: "running" };
    const next = render();
    expect(next.find((n) => n.id === "group")?.data.imageCount).toBe(0);
    expect(next.find((n) => n.id === "result")?.data.producerRunning).toBe(
      true,
    );
    expect(next.find((n) => n.id === "next")?.data.inputPreviews).toEqual([]);
    options.nodes = options.nodes.filter((n) => n.id !== "child");
    expect(render().some((n) => n.id === "child")).toBe(false);
  });
  it("keeps undo snapshots intact through React Flow moves, measurements, deletes and data edits", () => {
    const nodes = [node("image"), node("second")];
    const snapshot = canvasSnapshot(nodes, []);
    const original = structuredClone(snapshot);
    let edited = applyNodeChanges(
      [
        {
          type: "position",
          id: "image",
          position: { x: 100, y: 40 },
          dragging: true,
        },
        {
          type: "dimensions",
          id: "second",
          dimensions: { width: 400, height: 200 },
        },
        { type: "select", id: "second", selected: true },
      ],
      nodes,
    );
    edited = edited.map((n) => ({
      ...n,
      data: { ...n.data, label: "edited" },
    }));
    edited = applyNodeChanges([{ type: "remove", id: "image" }], edited);
    expect(edited).toHaveLength(1);
    expect(snapshot).toEqual(original);
    expect(snapshot.nodes).toBe(nodes);
  });
});
