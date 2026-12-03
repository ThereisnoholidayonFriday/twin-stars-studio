import { it, expect, vi, afterEach } from "vitest";
import { makeProject } from "./data";
import { captureCanvasChat, requestCanvasAssistant } from "./canvasAssistant";
import { projectFolders, resourceScope } from "./projectResources";
import { buildProjectContext } from "./projectMemory";
import { createProjectCopy } from "./projectMode";
import { createProjectExport, validateImportedProject } from "./utils";
const folder = { id: "f", name: "产品", path: "D:/产品", scope: "p" };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("keeps legacy folder compatibility but explicit empty links revoke fallback; copies and imports cannot inherit authorization", () => {
  const p = makeProject("资料", "quick");
  p.cover = "/images/chair.jpg";
  p.linkedFolder = folder;
  expect(projectFolders(p)).toEqual([folder]);
  p.linkedFolders = [];
  expect(projectFolders(p)).toEqual([]);
  p.linkedFolders = [folder];
  expect(projectFolders(createProjectCopy(p, "canvas"))).toEqual([]);
  const exported = createProjectExport(p);
  expect(exported.project.linkedFolders).toBeUndefined();
  const imported = validateImportedProject({
    ...exported,
    project: {
      ...exported.project,
      linkedFolders: [folder],
      folderMemories: {},
    },
  });
  expect(projectFolders(imported)).toEqual([]);
  expect(imported.folderMemories).toBeUndefined();
});
it("keeps file-derived replies in the UI without silently reusing them as current evidence", () => {
  const p = makeProject("资料", "quick");
  p.linkedFolders = [folder];
  p.messages = [
    {
      id: "a",
      role: "assistant",
      text: "旧规格42厘米",
      time: new Date().toISOString(),
      delivery: "complete",
      sourceRecords: [
        {
          folderId: "f",
          folderName: "产品",
          path: "a.txt",
          version: "v1",
          readAt: "",
        },
      ],
    },
  ];
  p.folderMemories = {
    m: {
      folderId: resourceScope([folder], p.id),
      modelId: "m",
      messages: [],
      sources: [],
      notes: ["旧规格42厘米"],
    },
  };
  expect(buildProjectContext(p, "规格")).not.toContain("旧规格42厘米");
  expect(p.messages).toHaveLength(1);
});
it("uses the shared reader for canvas research and validates final node changes separately", async () => {
  const p = makeProject("资料", "quick");
  p.id = "p";
  p.linkedFolders = [folder];
  p.assets = [];
  p.nodes = [];
  p.messages = [];
  const tool = vi.fn(async (_id, input) =>
    input.tool === "validate_sources"
      ? { ok: true, sources: input.sources.map((s: object) => ({ ...s, valid: true })) }
      : { ok: true, path: "a.txt", text: "产品需要系统蓝", version: "v1" },
  );
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  let calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              ok: true,
              text:
                ++calls === 1
                  ? '{"tool":"read_file","folderId":"f","path":"a.txt"}'
                  : '{"answer":"依据资料使用系统蓝","updates":[],"createImage":{"prompt":"系统蓝背景产品图","referenceIds":[]}}',
            },
          }),
        ),
    ),
  );
  const r = await requestCanvasAssistant(
    {
      id: "m",
      name: "model",
      provider: "custom",
      modelId: "text",
      baseUrl: "https://example.invalid",
      category: "reasoning",
      capabilities: ["text"],
      status: "unverified",
      concurrency: 1,
    },
    captureCanvasChat(p, []),
    "根据资料新建生图节点",
    [],
    true,
    new AbortController().signal,
    p,
  );
  expect(r.createImage?.prompt).toContain("系统蓝");
  expect(r.sourceRecords?.[0].path).toBe("a.txt");
  expect(p.nodes).toEqual([]);
  expect(calls).toBe(2);
});
