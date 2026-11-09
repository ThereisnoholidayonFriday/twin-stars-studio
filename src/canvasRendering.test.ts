import { describe, expect, it, vi } from "vitest";
import { applyNodeChanges, type Edge, type Node } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
import { applyCanvasDragPositions, canvasSnapshot, createCanvasRenderer } from "./canvasRendering";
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
describe('canvas drag position overlay', () => {
  it('preserves async additions, removals, data edits, selection and measurements during a drag', () => {
    const before = [node('dragged'), node('removed'), node('unchanged')];
    const canonical = [
      { ...before[0], selected: true, measured: { width: 420, height: 315 }, parentId: 'new-group', data: { ...before[0].data, url: 'new-result', status: 'done' } },
      before[2], node('new-output', 'result'),
    ];
    const positions = { dragged: { position: { x: 80, y: 60 }, dragging: true }, removed: { position: { x: 100, y: 90 }, dragging: true } };
    const merged = applyCanvasDragPositions(canonical, positions);
    expect(merged.map(item => item.id)).toEqual(['dragged', 'unchanged', 'new-output']);
    expect(merged[0]).toMatchObject({ position: { x: 80, y: 60 }, dragging: true, selected: true, parentId: 'new-group', measured: { width: 420, height: 315 }, data: { url: 'new-result', status: 'done' } });
    expect(merged[0].data).toBe(canonical[0].data);
    expect(merged[1]).toBe(canonical[1]);
    expect(merged[2]).toBe(canonical[2]);
    expect(canonical[0].position).toEqual({ x: 0, y: 0 });
    expect(before[0].data.url).toBe('data:image/png;base64,dragged');
    expect(positions.dragged.position).toEqual({ x: 80, y: 60 });
  });
  it('preserves references for no-op frames and only changes dragging when provided', () => {
    const nodes = [{ ...node('a'), dragging: true }];
    expect(applyCanvasDragPositions(nodes, {})).toBe(nodes);
    expect(applyCanvasDragPositions(nodes, { missing: { position: { x: 2, y: 3 } } })).toBe(nodes);
    expect(applyCanvasDragPositions(nodes, { a: { position: { x: 0, y: 0 } } })).toBe(nodes);
    expect(applyCanvasDragPositions(nodes, { a: { position: { x: 2, y: 3 } } })[0].dragging).toBe(true);
    expect(applyCanvasDragPositions(nodes, { a: { position: { x: 0, y: 0 }, dragging: false } })[0].dragging).toBe(false);
    expect(nodes[0].dragging).toBe(true);
  });
});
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
  it("passes known source dimensions to display thumbnails and preserves them during motion", () => {
    const source = node('large');
    source.data.width = 8192;
    source.data.height = 4096;
    const { options, render } = fixture([source, node('generate', 'generate')], [{ id: 'e', source: 'large', target: 'generate' }]);
    const first = render();
    const previews = first[1].data.inputPreviews;
    expect(previews).toMatchObject([{ id: 'large', width: 8192, height: 4096 }]);
    options.nodes = applyNodeChanges([{ id: 'large', type: 'position', position: { x: 50, y: 20 }, dragging: true }], options.nodes);
    expect(render()[1].data.inputPreviews).toBe(previews);
    options.nodes = options.nodes.map(n => n.id === 'large' ? { ...n, data: { ...n.data, width: 4096, height: 8192 } } : n);
    expect(render()[1].data.inputPreviews).toMatchObject([{ width: 4096, height: 8192 }]);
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
