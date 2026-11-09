import { afterEach, describe, expect, it, vi } from "vitest";
import { recoverMaxWorkflow } from "./maxWorkflowRecovery";
import { makeProject } from "./data";
import {
  newMaxWorkflow,
  runMaxWorkflow,
  validateMaxPlan,
  validateMaxReview,
  type MaxDependencies,
  type MaxItem,
} from "./maxWorkflow";
import type { Asset, ModelConfig } from "./types";
import { createProjectCopy } from "./projectMode";
afterEach(() => vi.unstubAllGlobals());
const source: Asset = {
  id: "product",
  name: "产品.png",
  url: "data:image/png;base64,eA==",
  width: 64,
  height: 32,
  version: 1,
  status: "source",
  origin: "import",
  createdAt: "2026-11-03",
};
const item: MaxItem = {
  id: "A1",
  title: "主图",
  purpose: "产品识别",
  copy: "",
  description: "保持产品结构",
  width: 64,
  height: 32,
  source: "需求.txt:1",
  referenceIds: [source.id],
};
const directions = ["D1", "D2", "D3"].map((id) => ({
  id,
  name: id,
  description: `具体构图${id}`,
  rules: `独立视觉规则${id}`,
  reason: `依据素材${id}`,
}));
const text: ModelConfig = {
  id: "vision",
  name: "看图",
  provider: "custom",
  baseUrl: "https://example.test/v1",
  modelId: "vision",
  category: "reasoning",
  status: "unverified",
  capabilities: ["vision", "text"],
  concurrency: 1,
};
const image: ModelConfig = {
  ...text,
  id: "image",
  modelId: "image",
  category: "image",
  capabilities: ["image", "edit"],
};
function fixture(
  options: {
    wrongSize?: boolean;
    failImage?: boolean;
    failFirstReview?: boolean;
    pauseAfterImage?: boolean;
  } = {},
) {
  let project = makeProject("真实资料测试", "set", false);
  project.assets = [source];
  project.maxWorkflow = newMaxWorkflow(project);
  let generated = 0,
    reviewed = 0;
  const stages: string[] = [];
  const request: MaxDependencies["request"] = vi.fn(
    async (_model, action, input) => {
      const base = {
        ok: true,
        elapsedMs: 1,
        checkedAt: new Date().toISOString(),
      };
      if (action === "image") {
        expect(
          project.maxWorkflow!.jobs.some((j) => j.status === "reserved"),
        ).toBe(true);
        generated++;
        if (options.pauseAfterImage)
          project.maxWorkflow = {
            ...project.maxWorkflow!,
            enabled: false,
            status: "paused",
          };
        return options.failImage
          ? { ...base, ok: false, error: "timeout" }
          : {
              ...base,
              images: [`https://example.test/result-${generated}.png`],
            };
      }
      const prompt = input.messages!.at(-1)!.content;
      const result = prompt.includes('只返回 {"ids"')
        ? { ids: [source.id] }
        : prompt.includes('返回 JSON：{"items"')
          ? {
              items: [item, { ...item, id: "A2", title: "细节" }],
              directions,
              gap: "",
            }
          : prompt.includes('返回 {"directionId"')
            ? { directionId: "D2", reason: "实际样图的轮廓清晰，符合产品资料" }
            : prompt.includes('返回 {"scores"')
              ? {
                  scores: [25, 20, 20, 25, 10],
                  observations: "产品轮廓与原图一致，文字可读，接触自然",
                  hardFailures:
                    options.failFirstReview && reviewed++ === 0
                      ? ["产品多出一个脚"]
                      : [],
                }
              : prompt.includes('返回 {"passed"')
                ? {
                    passed: true,
                    observations: "顺序完整，主次明确，构图有变化",
                  }
                : undefined;
      return {
        ...base,
        text: result
          ? JSON.stringify(result)
          : "来自需求.txt和实际产品像素的具体观察与完整画面描述",
      };
    },
  );
  const deps: MaxDependencies = {
    getProject: () => project,
    getModels: () => [text, image],
    save: async (patch) => {
      project = { ...project, ...patch };
      if (patch.maxWorkflow) stages.push(patch.maxWorkflow.phase);
    },
    request,
    images: async (refs) => refs.map((a) => a.url),
    cache: async (url) => url,
    dimensions: async () => ({
      width: options.wrongSize ? 32 : 64,
      height: 32,
    }),
  };
  return { deps, get: () => project, generated: () => generated, stages };
}
describe("Max autonomous execution", () => {
  it("uses one multi-capability member for reading, image editing and review", async () => {
    const f = fixture();
    const multi = { ...image, id: "multi", capabilities: ["text", "vision", "image", "edit"] };
    f.deps.getModels = () => [multi];
    f.get().activeChatModelId = multi.id;
    f.get().generationModelId = multi.id;
    f.get().maxWorkflow = newMaxWorkflow(f.get());
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.status).toBe("complete");
    expect(f.get().maxWorkflow?.textModelId).toBe(multi.id);
    expect(f.get().maxWorkflow?.imageModelId).toBe(multi.id);
  });
  it("continues the real folder reader beyond two 24-step boundaries, then completes downstream stages", async () => {
    const f = fixture();
    f.get().linkedFolder = {
      id: "root",
      path: "D:/fixture",
      name: "large-project",
    };
    const tool = vi.fn(async (_id: string, input: Record<string, unknown>) =>
      input.tool === "validate_sources"
        ? {
            ok: true,
            sources: (input.sources as object[]).map((s) => ({
              ...s,
              valid: true,
            })),
          }
        : {
            ok: true,
            path: input.path,
            version: "v1",
            text: "文件中的真实需求",
            images: [],
          },
    );
    vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        const text =
          calls <= 50
            ? JSON.stringify({
                tool: "read_file",
                path: `需求-${calls}.txt`,
                note: `已读取需求-${calls}.txt`,
              })
            : JSON.stringify({
                answer:
                  "已按文件读取完整图需与产品身份依据，可以进入视觉规划。",
              });
        return new Response(
          JSON.stringify({ data: { ok: true, text, elapsedMs: 1 } }),
        );
      }),
    );
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.error).toBeUndefined();
    expect(f.get().maxWorkflow?.status).toBe("complete");
    expect(f.get().maxWorkflow?.readingRounds).toBe(3);
    expect(f.get().maxWorkflow?.readingMemory?.sources).toHaveLength(50);
    expect(f.get().maxWorkflow?.readingMemory?.completedTools).toHaveLength(50);
    const reads = tool.mock.calls.filter(
      (call) => call[1].tool === "read_file",
    );
    expect(reads).toHaveLength(50);
    expect(new Set(reads.map((call) => JSON.stringify(call))).size).toBe(50);
    expect(calls).toBe(51);
    expect(f.generated()).toBe(4);
  });
  it("stops repeated identical reads rather than creating an infinite continuation loop", async () => {
    const f = fixture();
    f.get().linkedFolder = { id: "root", path: "D:/fixture", name: "repeat" };
    vi.stubGlobal("window", {
      studioDesktop: {
        folder: { tool: vi.fn(async () => ({ ok: true, text: "same" })) },
      },
    });
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              ok: true,
              text: '{"tool":"read_file","path":"same.txt"}',
              elapsedMs: 1,
            },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.error).toContain("没有新进展");
    expect(fetcher).toHaveBeenCalledTimes(48);
    expect(f.generated()).toBe(0);
  });
  it("keeps provider errors distinct from a resumable reader boundary", async () => {
    const f = fixture();
    f.get().linkedFolder = { id: "root", path: "D:/fixture", name: "failed" };
    vi.stubGlobal("window", { studioDesktop: { folder: { tool: vi.fn() } } });
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: { ok: false, error: "服务商额度不足", elapsedMs: 1 },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.error).toBe("服务商额度不足");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("automatically recovers the reported 0.1.20 failure while preserving memory and respecting real pauses", () => {
    const f = fixture();
    const project = f.get();
    project.linkedFolder = {
      id: "root",
      path: "D:/fixture",
      name: "large-project",
    };
    project.folderMemories = {
      vision: {
        folderId: "root",
        modelId: "vision",
        messages: [],
        sources: ["需求.txt [正文偏移 0]"],
      },
    };
    project.maxWorkflow = {
      ...project.maxWorkflow!,
      status: "failed",
      error: "已保存进度，发送“继续”接着处理。",
    };
    const next = recoverMaxWorkflow(project);
    expect(next.maxWorkflow?.status).toBe("waiting");
    expect(next.folderMemories).toBe(project.folderMemories);
    expect(next.maxWorkflow?.runId).toBe(project.maxWorkflow.runId);
    project.maxWorkflow.status = "paused";
    expect(recoverMaxWorkflow(project)).toBe(project);
    project.maxWorkflow.status = "running";
    project.maxWorkflow.jobs = [
      {
        id: "pending",
        itemId: "A1",
        directionId: "D1",
        role: "sample",
        status: "reserved",
        attempts: 1,
      },
    ];
    expect(recoverMaxWorkflow(project).maxWorkflow?.status).toBe("paused");
    project.maxWorkflow.jobs = [];
    expect(recoverMaxWorkflow(project).maxWorkflow?.status).toBe("waiting");
  });
  it("reads actual references, plans and advances all stages, reuses selected sample and records fresh-context reviews", async () => {
    const f = fixture();
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.error).toBeUndefined();
    expect(f.get().maxWorkflow?.status).toBe("complete");
    expect([...new Set(f.stages)]).toEqual([
      "intake",
      "research",
      "directions",
      "samples",
      "production",
      "review",
      "complete",
    ]);
    expect(f.generated()).toBe(4);
    expect(f.get().assets).toHaveLength(5);
    expect(
      f
        .get()
        .maxWorkflow?.jobs.filter((j) => j.role === "final")
        .every((j) => j.review?.passed),
    ).toBe(true);
    expect(f.get().optionsConfirmed).toBe(false);
    expect(f.get().outlineConfirmed).toBe(false);
    const count = vi.mocked(f.deps.request!).mock.calls.length;
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(vi.mocked(f.deps.request!).mock.calls).toHaveLength(count);
  });
  it("never marks wrong native dimensions passed or repeatedly spends on unsupported dimensions", async () => {
    const f = fixture({ wrongSize: true });
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.get().maxWorkflow?.status).toBe("failed");
    expect(
      f
        .get()
        .maxWorkflow?.jobs.filter((j) => j.role === "final")
        .every((j) =>
          j.review?.hardFailures.some((s) => s.includes("实际 32×32")),
        ),
    ).toBe(true);
    expect(f.generated()).toBe(4);
  });
  it("stops on a timeout without automatic repeated generation", async () => {
    const f = fixture({ failImage: true });
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.generated()).toBe(1);
    expect(f.get().maxWorkflow?.status).toBe("failed");
    expect(f.get().maxWorkflow?.spending?.["sample-D1"]).toBe(1);
  });
  it("keeps an in-flight result when paused and does not start the next call", async () => {
    const f = fixture({ pauseAfterImage: true });
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.generated()).toBe(1);
    expect(f.get().assets).toHaveLength(2);
    expect(f.get().maxWorkflow?.status).toBe("paused");
    expect(f.get().maxWorkflow?.jobs[0].assetId).toBeTruthy();
  });
  it("repairs an actual review failure within the logical-asset budget", async () => {
    const f = fixture({ failFirstReview: true });
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.generated()).toBe(5);
    expect(f.get().maxWorkflow?.status).toBe("complete");
    const repaired = f.get().maxWorkflow?.jobs.find((j) => j.id === "final-A1");
    expect(repaired?.attempts).toBe(2);
    expect(repaired?.review?.passed).toBe(true);
  });
  it("does not resume an unknown reservation after a restart", async () => {
    const f = fixture();
    f.get().maxWorkflow!.jobs.push({
      id: "sample-D1",
      itemId: "A1",
      directionId: "D1",
      role: "sample",
      status: "reserved",
      attempts: 1,
    });
    await runMaxWorkflow(f.deps, new AbortController().signal);
    expect(f.generated()).toBe(0);
    expect(f.get().maxWorkflow?.error).toContain("尚未确认");
  });
  it("rejects fabricated source IDs, incomplete directions, and invalid review scores", () => {
    const f = fixture();
    expect(() =>
      validateMaxPlan(
        { items: [{ ...item, referenceIds: ["missing"] }], directions },
        f.get(),
      ),
    ).toThrow();
    expect(() =>
      validateMaxPlan(
        { items: [item], directions: directions.slice(1) },
        f.get(),
      ),
    ).toThrow();
    expect(() =>
      validateMaxReview(
        {
          scores: [100, 100, 100, 100, 100],
          observations: "all fine",
          hardFailures: [],
        },
        source,
        item,
        text.id,
        "A",
      ),
    ).toThrow();
    expect(createProjectCopy(f.get(), "canvas").maxWorkflow).toBeUndefined();
  });
});
