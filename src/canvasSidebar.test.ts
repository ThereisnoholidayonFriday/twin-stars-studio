import { expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import type { CanvasNodeData, CanvasPromptRecord } from "./types";
import { initialState, makeProject } from "./data";
import {
  appendPromptRecord,
  collectCanvasNode,
  hasNodeSidebar,
  nodePrompt,
  recordNodePrompt,
  resultProducers,
} from "./canvasSidebar";
import { reuseAsset } from "./assetLibrary";
import { pasteFragment } from "./canvasGraph";

const card = (
  id: string,
  data: Partial<CanvasNodeData> = {},
): Node<CanvasNodeData> => ({
  id,
  type: "studio",
  position: { x: 0, y: 0 },
  data: { kind: "image", label: id, ...data },
});
it("offers contextual panels for seven simple types while keeping complex tasks separate", () => {
  for (const kind of ["image", "result", "prompt", "group"] as const)
    expect(hasNodeSidebar(card("n", { kind }).data)).toBe(true);
  for (const operation of ["image-collect", "image-select", "text-join"])
    expect(
      hasNodeSidebar(card("n", { kind: "generate", operation }).data),
    ).toBe(true);
  for (const operation of ["generate", "repair", "migrate", "detail"])
    expect(
      hasNodeSidebar(card("n", { kind: "generate", operation }).data),
    ).toBe(false);
});
it("uses the saved generation snapshot, allows explicit clearing and never invents a legacy prompt", () => {
  const project = makeProject("QA", "quick");
  project.assets = [
    {
      id: "asset",
      name: "old",
      prompt: "original",
      url: "/image.png",
      width: 32,
      height: 32,
      version: 1,
      status: "source",
      origin: "import",
      createdAt: "now",
    },
  ];
  expect(nodePrompt(card("result", { assetId: "asset" }), project)).toBe(
    "original",
  );
  expect(
    nodePrompt(card("result", { assetId: "asset", prompt: "" }), project),
  ).toBe("");
  expect(nodePrompt(card("legacy"), project)).toBe("");
});
it("keeps immutable prompt records and distinguishes saves from executions without blur duplicates", () => {
  const record: CanvasPromptRecord = {
    id: "r",
    text: "scene",
    source: "saved",
    createdAt: "2026-11-04",
    nodeId: "a",
  };
  const nodes = [card("a"), card("b")];
  const next = recordNodePrompt(nodes, "a", record);
  expect(next[1]).toBe(nodes[1]);
  expect(nodes[0].data.promptHistory).toBeUndefined();
  const history = next[0].data.promptHistory!;
  expect(appendPromptRecord(history, { ...record, id: "duplicate" })).toBe(
    history,
  );
  expect(appendPromptRecord(history, { ...record, text: " " })).toBe(history);
  expect(
    appendPromptRecord(history, { ...record, source: "executed" }),
  ).toHaveLength(2);
  expect(JSON.parse(JSON.stringify(next))[0].data.promptHistory[0].text).toBe(
    "scene",
  );
});
it("collects a legacy image atomically and reuses an independent copy in another project", () => {
  const project = makeProject("Source", "quick"),
    target = makeProject("Target", "quick");
  project.nodes = [card("n", { url: "/source.png", width: 400, height: 300 })];
  project.assets = [];
  const state = { ...initialState(), projects: [project, target] };
  const collected = collectCanvasNode(state, project.id, "n");
  expect(collected.projects[0].assets).toHaveLength(1);
  expect(collected.sharedAssets).toHaveLength(1);
  expect(state.projects[0].assets).toHaveLength(0);
  const again = collectCanvasNode(collected, project.id, "n");
  expect(again.sharedAssets).toHaveLength(1);
  const reused = reuseAsset(again, again.sharedAssets![0].id, target.id);
  const copy = reused.projects[1].assets.at(-1)!;
  expect(copy.url).toBe("/source.png");
  expect(copy.id).not.toBe(again.sharedAssets![0].id);
  expect(collectCanvasNode(state, project.id, "missing")).toBe(state);
});
it("locates real producers and remaps sidebar task ownership on duplication", () => {
  const source = card("source"),
    task = card("task", { kind: "generate", sidebarSourceId: "source" }),
    result = card("result", { kind: "result" });
  const edge = { id: "e", source: "task", target: "result" };
  expect(resultProducers([source, task, result], [edge], "result")).toEqual([
    task,
  ]);
  expect(resultProducers([source, result], [edge], "result")).toEqual([]);
  const pasted = pasteFragment({ nodes: [source, task], edges: [] });
  expect(pasted.nodes[1].data.sidebarSourceId).toBe(pasted.nodes[0].id);
  expect(
    pasteFragment({ nodes: [task], edges: [] }).nodes[0].data.sidebarSourceId,
  ).toBeUndefined();
});
