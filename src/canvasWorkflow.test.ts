import { describe, expect, it } from "vitest";
import type { Node, Edge } from "@xyflow/react";
import type { CanvasNodeData } from "./types";
import {
  planCanvasWorkflow,
  executeCanvasWorkflow,
  joinCanvasText,
  selectCanvasImages,
} from "./canvasWorkflow";
import { getOperation, operationNeedsModel } from "./canvasOperations";
import { resolveOperationSources } from "./canvasGraph";

const node = (
  id: string,
  kind: CanvasNodeData["kind"] = "generate",
  parentId?: string,
): Node<CanvasNodeData> => ({
  id,
  position: { x: 0, y: 0 },
  data: { kind, label: id },
  parentId,
});
const edge = (source: string, target: string): Edge => ({
  id: `${source}-${target}`,
  source,
  target,
});
describe("canvas workflow execution", () => {
  it("stops before downstream work after failure and retains completed progress", async () => {
    const calls: string[] = [],
      progress: number[] = [];
    const result = await executeCanvasWorkflow(
      ["a", "b", "c"],
      async (id) => {
        calls.push(id);
        return id !== "b";
      },
      () => false,
      (done) => progress.push(done),
    );
    expect(calls).toEqual(["a", "b"]);
    expect(progress).toEqual([1]);
    expect(result).toEqual({ completed: 1, status: "blocked" });
  });
  it("honors cancellation during a running task without starting another", async () => {
    let cancelled = false,
      release!: (ok: boolean) => void;
    const calls: string[] = [];
    const result = executeCanvasWorkflow(
      ["a", "b"],
      (id) => {
        calls.push(id);
        return new Promise((resolve) => {
          release = resolve;
        });
      },
      () => cancelled,
      () => {},
    );
    cancelled = true;
    release(true);
    expect(await result).toEqual({ completed: 0, status: "stopped" });
    expect(calls).toEqual(["a"]);
  });
  it("runs shared dependencies once, before selected consumers, excluding unrelated branches", () => {
    const nodes = [
      node("out"),
      node("other"),
      node("a"),
      node("b"),
      node("source", "image"),
    ];
    expect(
      planCanvasWorkflow(
        nodes,
        [
          edge("source", "a"),
          edge("a", "b"),
          edge("a", "out"),
          edge("b", "out"),
        ],
        ["out"],
      ),
    ).toEqual(["a", "b", "out"]);
  });
  it("rejects imported cycles instead of hanging or running a partial plan", () => {
    expect(() =>
      planCanvasWorkflow(
        [node("a"), node("b")],
        [edge("a", "b"), edge("b", "a")],
      ),
    ).toThrow("循环");
  });
  it("includes nested group tasks but does not rerun an immutable image result's producer", () => {
    const nodes = [
      node("g", "group"),
      node("nested", "group", "g"),
      node("a", "generate", "nested"),
      node("next"),
      node("history", "result"),
      node("producer"),
    ];
    expect(planCanvasWorkflow(nodes, [edge("g", "next")], ["next"])).toEqual([
      "a",
      "next",
    ]);
    expect(
      planCanvasWorkflow(
        nodes,
        [edge("producer", "history"), edge("history", "next")],
        ["next"],
      ),
    ).toEqual(["next"]);
  });
  it("handles missing links and selects all tasks only when selection is empty", () => {
    const nodes = [node("source", "image"), node("a"), node("b")];
    expect(
      planCanvasWorkflow(nodes, [edge("missing", "a")], ["source"]),
    ).toEqual([]);
    expect(planCanvasWorkflow(nodes, [])).toEqual(["a", "b"]);
  });
});
describe("local utility nodes", () => {
  it("keeps text connection order, trims empty inputs and allows intentional repeats", () => {
    expect(
      joinCanvasText([" 主体 ", "", "主体", "光线"], " 背景 ", {
        separator: "paragraph",
      }),
    ).toBe("主体\n\n光线\n\n背景");
    expect(
      joinCanvasText(["主体", "主体"], "", {
        deduplicate: false,
        separator: "comma",
      }),
    ).toBe("主体，主体");
  });
  it("retains image selection across reorder and refuses a removed selection", () => {
    const a = { id: "a" },
      b = { id: "b" };
    expect(selectCanvasImages("image-select", [a, b], "b")).toEqual([b]);
    expect(selectCanvasImages("image-select", [b, a], "b")).toEqual([b]);
    expect(() => selectCanvasImages("image-select", [a], "b")).toThrow(
      "重新选择",
    );
    expect(selectCanvasImages("image-collect", [a, b])).toEqual([a, b]);
  });
  it("passes only the latest collected batch to downstream and needs no model", () => {
    const collect = {
      ...node("collect"),
      data: {
        kind: "generate" as const,
        label: "collect",
        operation: "image-collect",
      },
    };
    const old = {
      ...node("old", "result"),
      data: {
        kind: "result" as const,
        label: "old",
        outputBatchId: "old",
        stale: true,
      },
    };
    const current = ["a", "b"].map((id) => ({
      ...node(id, "result"),
      data: { kind: "result" as const, label: id, outputBatchId: "new" },
    }));
    const edges = [
      edge("collect", "old"),
      ...current.map((item) => edge("collect", item.id)),
      edge("collect", "next"),
    ];
    expect(
      resolveOperationSources(
        [collect, old, ...current, node("next")],
        edges,
        "next",
      ).map((item) => item.id),
    ).toEqual(["a", "b"]);
    for (const id of ["image-collect", "image-select", "text-join"]) {
      expect(operationNeedsModel(id)).toBe(false);
      expect(getOperation(id).showSize).toBe(false);
    }
  });
});
