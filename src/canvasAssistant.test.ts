import { afterEach, expect, it, vi } from "vitest";
import {
  captureCanvasChat,
  planCanvasAssistantChanges,
  requestCanvasAssistant,
} from "./canvasAssistant";
import type { Project, ModelConfig, CanvasNodeData } from "./types";
const node = (id: string, data: Partial<CanvasNodeData> = {}) => ({
  id,
  type: "studio",
  position: { x: 0, y: 0 },
  data: { kind: "prompt" as const, label: id, prompt: "old", ...data },
});
const project = () =>
  ({
    id: "p",
    nodes: [
      node("text"),
      node("gen", { kind: "generate", operation: "generate", count: 1 }),
      node("image", { kind: "image", url: "data:image/png;base64,test" }),
    ],
    edges: [{ id: "e", source: "image", target: "gen" }],
  }) as Project;
const model: ModelConfig = {
  id: "m",
  name: "Vision",
  provider: "custom",
  modelId: "vision",
  baseUrl: "http://localhost/v1",
  status: "unverified",
  category: "reasoning",
  capabilities: ["text", "vision"],
  concurrency: 1,
};
const imageModel: ModelConfig = {
  ...model,
  category: "image",
  capabilities: ["image", "edit"],
};
const snapshot = () => captureCanvasChat(project(), ["gen"]);
afterEach(() => vi.unstubAllGlobals());
it("captures selected nodes and upstream image bytes without selecting upstream for edits", () => {
  const s = snapshot();
  expect(s.selectedIds).toEqual(["gen"]);
  expect(s.nodes.map((n) => n.id)).toEqual(["gen", "image"]);
  expect(captureCanvasChat(project(), []).nodes).toEqual([]);
});
it("expands group references and rejects too many images instead of silently dropping them", () => {
  const p = project();
  p.nodes.push(node("group", { kind: "group" }));
  p.nodes.push(
    ...Array.from({ length: 17 }, (_, i) => ({
      ...node(`im${i}`, { kind: "image", url: "data:image/png;base64,x" }),
      parentId: "group",
    })),
  );
  expect(() => captureCanvasChat(p, ["group"])).toThrow("16 张");
});
it("atomically synchronizes generation counts and dimensions without mutating the input", () => {
  const p = project();
  const plan = planCanvasAssistantChanges(
    p,
    snapshot(),
    {
      answer: "ok",
      updates: [
        { nodeId: "gen", fields: { count: 3, width: 2400, height: 1600 } },
      ],
    },
    () => "new",
  );
  expect(plan.nodes.find((n) => n.id === "gen")?.data).toMatchObject({
    count: 3,
    params: { count: 3 },
    width: 2400,
    height: 1600,
    outputSizeMode: "custom",
    sizeMode: "manual",
  });
  expect(p.nodes[1].data.count).toBe(1);
});
it.each([
  { nodeId: "image", fields: { label: "bad" } },
  { nodeId: "gen", fields: { url: "https://bad.test" } },
  { nodeId: "gen", fields: { modelId: "bad" } },
  { nodeId: "gen", fields: { count: 0 } },
  { nodeId: "gen", fields: { width: 1024 } },
])("rejects unauthorized or invalid changes: %j", (update) => {
  expect(() =>
    planCanvasAssistantChanges(
      project(),
      snapshot(),
      { answer: "", updates: [update] },
      () => "new",
    ),
  ).toThrow();
});
it("does not partially apply when a later update is invalid", () => {
  const p = project();
  const before = structuredClone(p);
  const s = captureCanvasChat(p, ["text", "gen"]);
  expect(() =>
    planCanvasAssistantChanges(
      p,
      s,
      {
        answer: "",
        updates: [
          { nodeId: "text", fields: { prompt: "new" } },
          { nodeId: "gen", fields: { count: 99 } },
        ],
      },
      () => "new",
    ),
  ).toThrow();
  expect(p).toEqual(before);
});
it("rejects stale node content, changed edges, switched projects and locked nodes", () => {
  const reply = {
    answer: "",
    updates: [{ nodeId: "gen", fields: { prompt: "new" } }],
  };
  const s = snapshot();
  const p = project();
  p.nodes[1].data.prompt = "manual edit";
  expect(() => planCanvasAssistantChanges(p, s, reply, () => "new")).toThrow(
    "变化",
  );
  const q = project();
  q.edges = [];
  expect(() => planCanvasAssistantChanges(q, s, reply, () => "new")).toThrow(
    "连线",
  );
  expect(() =>
    planCanvasAssistantChanges(
      { ...project(), id: "other" },
      s,
      reply,
      () => "new",
    ),
  ).toThrow("切换");
  const r = project();
  r.nodes[1].data.locked = true;
  expect(() =>
    planCanvasAssistantChanges(
      r,
      captureCanvasChat(r, ["gen"]),
      reply,
      () => "new",
    ),
  ).toThrow("锁定");
});
it("creates a real editable image node and reference edge without calling any model", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  let i = 0;
  const reply = {
    answer: "",
    updates: [],
    createImage: {
      prompt: "blue background",
      referenceIds: ["image"],
      count: 2,
      resolution: "4K",
    },
  };
  const plan = planCanvasAssistantChanges(
    project(),
    snapshot(),
    reply,
    () => `new${++i}`,
    imageModel,
  );
  expect(plan.nodes.at(-1)?.data).toMatchObject({
    operation: "generate",
    count: 2,
    params: { count: 2 },
    modelId: "m",
    resolution: "4K",
  });
  expect(plan.edges.at(-1)).toMatchObject({ source: "image", target: "new1" });
  expect(fetcher).not.toHaveBeenCalled();
  expect(() =>
    planCanvasAssistantChanges(project(), snapshot(), reply, () => "new"),
  ).toThrow("图像模型");
});
it("sends actual selected reference images and never executes malformed replies", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          data: { ok: true, text: '{"answer":"好","updates":[]}' },
        }),
      ),
  );
  vi.stubGlobal("fetch", fetcher);
  await requestCanvasAssistant(
    { ...model, category: "image", capabilities: ["text", "vision", "image", "edit"] },
    snapshot(),
    "看图",
    [],
    true,
    new AbortController().signal,
  );
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.messages.at(-1).images).toEqual(["data:image/png;base64,test"]);
  fetcher.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({ data: { ok: true, text: "I changed it" } }),
      ),
  );
  await expect(
    requestCanvasAssistant(
      model,
      snapshot(),
      "修改",
      [],
      true,
      new AbortController().signal,
    ),
  ).rejects.toThrow("格式");
  await expect(
    requestCanvasAssistant(
      { ...model, capabilities: ["text"] },
      snapshot(),
      "看图",
      [],
      true,
      new AbortController().signal,
    ),
  ).rejects.toThrow("看图");
});
