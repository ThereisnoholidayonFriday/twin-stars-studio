import { it, expect, vi, afterEach } from "vitest";
import { requestFolderAgent, parseFolderAction } from "./folderAgent";
import { modelRequest } from "./modelApi";
import type { ModelConfig, Asset } from "./types";
vi.mock("./modelApi", () => ({
  modelRequest: vi.fn(),
  modelIsImage: (model: ModelConfig) => model.category === "image",
}));
const model = {
  id: "m",
  name: "配置的 API",
  category: "reasoning",
  baseUrl: "https://example.invalid",
  modelId: "configured",
  capabilities: ["text", "vision"],
} as ModelConfig;
const folder = { id: "authorized", name: "产品项目", path: "D:/产品项目" };
const reply = (text: string) => ({
  ok: true,
  text,
  elapsedMs: 1,
  checkedAt: "",
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it('accepts a multi-capability image-category model for folder conversation', async () => {
  vi.stubGlobal('window', { studioDesktop: {} });
  vi.mocked(modelRequest).mockResolvedValue(reply('{"answer":"可继续对话"}'));
  const result = await requestFolderAgent({ ...model, category: 'image', capabilities: ['text', 'vision', 'image', 'edit'] }, undefined, '你好', new AbortController().signal);
  expect(result.delivery).toBe('complete');
  expect(result.text).toContain('可继续对话');
  expect(modelRequest).toHaveBeenCalledOnce();
});
it("uses the shared project context and fresh history instead of replaying stale model-specific conversation", async () => {
  vi.stubGlobal("window", { studioDesktop: {} });
  vi.mocked(modelRequest).mockResolvedValue(reply('{"answer":"按新要求继续"}'));
  await requestFolderAgent(
    model,
    undefined,
    "继续",
    new AbortController().signal,
    {
      folderId: "p",
      modelId: model.id,
      messages: [{ role: "user", content: "旧的已删除要求" }],
      sources: [],
      notes: ["已读产品资料"],
    },
    undefined,
    undefined,
    {
      references: [],
      documents: [],
      scopeId: "p",
      history: [],
      projectContext: "其他成员已确认：保留产品结构",
    },
  );
  const sent = JSON.stringify(
    vi.mocked(modelRequest).mock.calls[0][2]?.messages,
  );
  expect(sent).toContain("其他成员已确认：保留产品结构");
  expect(sent).toContain("已读产品资料");
  expect(sent).not.toContain("旧的已删除要求");
});
it("provides web tools without requiring a linked folder and preserves conversation context", async () => {
  const tool = vi.fn().mockResolvedValue({
    ok: true,
    url: "https://example.com/",
    text: "网页实读内容",
  });
  vi.stubGlobal("window", {
    studioDesktop: { web: { tool, cancel: vi.fn() } },
  });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('{"tool":"read_webpage","url":"https://example.com/"}'),
    )
    .mockResolvedValueOnce(reply('{"answer":"根据网页实读内容分析。"}'));
  const result = await requestFolderAgent(
    model,
    undefined,
    "读取这个网页",
    new AbortController().signal,
    undefined,
    undefined,
    undefined,
    {
      references: [],
      documents: [],
      allowWeb: true,
      scopeId: "p1",
      history: [{ role: "user", content: "之前的设计要求" }],
    },
  );
  expect(result.delivery).toBe("complete");
  expect(result.folderMemory.folderId).toBe("p1");
  expect(result.folderMemory.sources.join()).toContain("https://example.com/");
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls[0])).toContain(
    "之前的设计要求",
  );
  expect(tool).toHaveBeenCalledOnce();
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls[1])).toContain(
    "网页实读内容",
  );
});
it("does not execute unavailable file tools and explains the folder selection entry", async () => {
  vi.stubGlobal("window", { studioDesktop: {} });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"secret.txt"}'))
    .mockResolvedValueOnce(
      reply('{"answer":"请点击关联文件夹，选中资料目录。"}'),
    );
  const result = await requestFolderAgent(
    model,
    undefined,
    "看本机资料",
    new AbortController().signal,
  );
  expect(result.text).toContain("关联文件夹");
  expect(result.folderMemory.sources).toEqual([]);
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls[1])).toContain(
    "尚未关联文件夹",
  );
});
it("cancels an in-flight web read without submitting a follow-up model call", async () => {
  const controller = new AbortController();
  const cancel = vi.fn().mockResolvedValue({ ok: true });
  const tool = vi.fn(async () => {
    controller.abort();
    return { ok: false, error: "已停止" };
  });
  vi.stubGlobal("window", { studioDesktop: { web: { tool, cancel } } });
  vi.mocked(modelRequest).mockResolvedValueOnce(
    reply('{"tool":"read_webpage","url":"https://example.com"}'),
  );
  const result = await requestFolderAgent(
    model,
    undefined,
    "看网页",
    controller.signal,
    undefined,
    undefined,
    undefined,
    { references: [], documents: [], allowWeb: true },
  );
  expect(result.stopReason).toBe("cancelled");
  expect(cancel).toHaveBeenCalledOnce();
  expect(modelRequest).toHaveBeenCalledOnce();
});
it("reopens a historical project image without another upload", async () => {
  vi.stubGlobal("window", { studioDesktop: {} });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('{"tool":"open_project_image","id":"previous-image"}'),
    )
    .mockResolvedValueOnce(reply('{"answer":"已重新查看项目图片。"}'));
  const asset = {
    id: "previous-image",
    name: "之前的产品图",
    url: "data:image/png;base64,fixture",
  } as Asset;
  const result = await requestFolderAgent(
    model,
    undefined,
    "再看看之前的图",
    new AbortController().signal,
    undefined,
    undefined,
    undefined,
    { references: [], documents: [], projectAssets: [asset] },
  );
  expect(result.delivery).toBe("complete");
  expect(
    vi.mocked(modelRequest).mock.calls[1][2]?.messages?.at(-1)?.images,
  ).toEqual([asset.url]);
  expect(result.folderMemory.sources.join()).toContain("previous-image");
});
it("awaits asynchronous checkpoint persistence before continuing to the next model request", async () => {
  const tool = vi.fn().mockResolvedValue({ ok: true, text: "产品资料" });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  let saved = false;
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"需求.txt"}'))
    .mockImplementationOnce(async () => {
      expect(saved).toBe(true);
      return reply('{"answer":"已读资料"}');
    });
  const result = await requestFolderAgent(
    model,
    folder,
    "读取需求",
    new AbortController().signal,
    undefined,
    undefined,
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      saved = true;
    },
  );
  expect(result.stopReason).toBe("complete");
});
it("lets the configured model select one relevant file without bulk importing or sending all images", async () => {
  const tool = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, entries: [{ path: "需求.txt" }] })
    .mockResolvedValueOnce({ ok: true, text: "色号蓝色", images: [] });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"list_files"}'))
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"需求.txt"}'))
    .mockResolvedValueOnce(reply('{"answer":"依据需求.txt，色号蓝色。"}'));
  const result = await requestFolderAgent(
    model,
    folder,
    "产品什么颜色？",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("complete");
  expect(result.text).toContain("色号蓝色");
  expect(tool).toHaveBeenCalledTimes(2);
  expect(result.folderMemory.sources).toEqual(["需求.txt [正文偏移 0]"]);
  expect(
    vi
      .mocked(modelRequest)
      .mock.calls.every((call) => call[0].timeoutSeconds === 300),
  ).toBe(true);
  expect(
    vi
      .mocked(modelRequest)
      .mock.calls[0][2]?.messages?.some((message) => message.images),
  ).toBe(false);
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls[2])).toContain(
    "色号蓝色",
  );
});
it("preserves successful tool results after timeout so continue can answer without re-reading", async () => {
  const tool = vi.fn().mockImplementation(async (_id, input) =>
    input.tool === "validate_sources"
      ? {
          ok: true,
          sources: input.sources.map((source: object) => ({
            ...source,
            valid: true,
          })),
        }
      : {
          ok: true,
          path: "需求.txt",
          version: "v1",
          text: "批次编号RZ-010",
          images: [],
        },
  );
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"需求.txt"}'))
    .mockResolvedValueOnce({
      ok: false,
      error: "请求超时",
      elapsedMs: 300000,
      checkedAt: "",
    });
  const failed = await requestFolderAgent(
    model,
    folder,
    "读取编号",
    new AbortController().signal,
  );
  expect(failed.delivery).toBe("failed");
  expect(failed.folderMemory.sources).toHaveLength(1);
  vi.mocked(modelRequest).mockResolvedValueOnce(
    reply('{"answer":"编号 RZ-010，来自需求.txt。"}'),
  );
  const resumed = await requestFolderAgent(
    model,
    folder,
    "继续",
    new AbortController().signal,
    failed.folderMemory,
  );
  expect(resumed.delivery).toBe("complete");
  expect(
    tool.mock.calls.filter((call) => call[1].tool === "read_file"),
  ).toHaveLength(1);
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls.at(-1))).toContain(
    "批次编号RZ-010",
  );
});
it("sends only the opened image and rejects commands outside the allowlist", async () => {
  const tool = vi.fn().mockResolvedValue({
    ok: true,
    image: "data:image/jpeg;base64,fixture",
    name: "图1",
  });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('{"tool":"open_image","path":"图.png","imageIndex":0}'),
    )
    .mockResolvedValueOnce(reply('{"answer":"图中有产品"}'));
  await requestFolderAgent(
    model,
    folder,
    "看图片",
    new AbortController().signal,
  );
  expect(
    vi.mocked(modelRequest).mock.calls[1][2]?.messages?.at(-1)?.images,
  ).toEqual(["data:image/jpeg;base64,fixture"]);
  expect(() => parseFolderAction('{"tool":"exec","command":"delete"}')).toThrow(
    "不支持",
  );
});

it("accepts prose-wrapped JSON and a normal final answer after actually reading", async () => {
  expect(
    parseFolderAction(
      '先读文件。\n```json\n{"tool":"read_file","path":"a{1}.txt"}\n```',
    ),
  ).toMatchObject({ tool: "read_file", path: "a{1}.txt" });
  const tool = vi.fn().mockResolvedValue({ ok: true, text: "编号 RZ-010" });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('我先读取：{"tool":"read_file","path":"需求.txt"}'),
    )
    .mockResolvedValueOnce(reply("根据需求.txt，编号为 RZ-010。"));
  const result = await requestFolderAgent(
    model,
    folder,
    "编号？",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("complete");
  expect(result.text).toContain("RZ-010");
  expect(tool).toHaveBeenCalledOnce();
});
it("repairs malformed tool output without executing it", async () => {
  const tool = vi.fn().mockResolvedValue({ ok: true, text: "蓝色" });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":'))
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"需求.txt"}'))
    .mockResolvedValueOnce(reply("需求.txt：蓝色"));
  const result = await requestFolderAgent(
    model,
    folder,
    "颜色？",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("complete");
  expect(tool).toHaveBeenCalledOnce();
});
it("removes an explicit cap once after confirmed exhaustion and keeps the already read context", async () => {
  const tool = vi.fn().mockResolvedValue({ ok: true, text: "蓝色" });
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"需求.txt"}'))
    .mockResolvedValueOnce({
      ok: false,
      error: "额度耗尽",
      outputTruncated: true,
      elapsedMs: 1,
      checkedAt: "",
    })
    .mockResolvedValueOnce(reply("需求.txt：蓝色"));
  const result = await requestFolderAgent(
    { ...model, maxOutputTokens: 8192 },
    folder,
    "颜色？",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("complete");
  expect(tool).toHaveBeenCalledOnce();
  const calls = vi.mocked(modelRequest).mock.calls;
  expect(calls[1][0].maxOutputTokens).toBe(8192);
  expect(calls[2][0].maxOutputTokens).toBeUndefined();
  expect(JSON.stringify(calls[2][2])).toContain("蓝色");
});
it("does not resubmit exhausted provider-default requests with another artificial limit", async () => {
  const tool = vi.fn();
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest).mockResolvedValue({
    ok: false,
    error: "模型输出额度已耗尽",
    outputTruncated: true,
    elapsedMs: 1,
    checkedAt: "",
  });
  const result = await requestFolderAgent(
    model,
    folder,
    "读取",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("failed");
  expect(result.text).toBe("暂未完成，请重试。");
  expect(result.errorDetail).toContain("额度已耗尽");
  expect(modelRequest).toHaveBeenCalledOnce();
  expect(vi.mocked(modelRequest).mock.calls[0][0].maxOutputTokens).toBeUndefined();
  expect(tool).not.toHaveBeenCalled();
});
it("does not retry a timeout automatically or execute multiple suggested actions", async () => {
  expect(() =>
    parseFolderAction('{"tool":"list_files"} {"tool":"read_file","path":"a"}'),
  ).toThrow();
  vi.stubGlobal("window", { studioDesktop: { folder: { tool: vi.fn() } } });
  vi.mocked(modelRequest).mockResolvedValue({
    ok: false,
    error: "请求超时",
    elapsedMs: 1,
    checkedAt: "",
  });
  const result = await requestFolderAgent(
    model,
    folder,
    "读取",
    new AbortController().signal,
  );
  expect(result.delivery).toBe("failed");
  expect(modelRequest).toHaveBeenCalledOnce();
});
it("routes tools only to the project's selected folders and attaches live source records", async () => {
  const second = { id: "second", name: "品牌", path: "D:/品牌" };
  const tool = vi.fn().mockImplementation(async (id, input) =>
    input.tool === "validate_sources"
      ? {
          ok: true,
          sources: input.sources.map((s: object) => ({ ...s, valid: true })),
        }
      : { ok: true, path: "brand.txt", version: "v2", text: "品牌蓝色" },
  );
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('{"tool":"read_file","folderId":"outside","path":"secret.txt"}'),
    )
    .mockResolvedValueOnce(
      reply('{"tool":"read_file","folderId":"second","path":"brand.txt"}'),
    )
    .mockResolvedValueOnce(
      reply('{"answer":"采用品牌蓝色","note":"brand.txt 规定蓝色"}'),
    );
  const r = await requestFolderAgent(
    model,
    folder,
    "品牌颜色",
    new AbortController().signal,
    undefined,
    undefined,
    undefined,
    { references: [], documents: [], scopeId: "p", folders: [folder, second] },
  );
  expect(r.delivery).toBe("complete");
  expect(tool.mock.calls.some((c) => c[0] === "outside")).toBe(false);
  expect(r.sourceRecords?.[0]).toMatchObject({
    folderId: "second",
    path: "brand.txt",
    version: "v2",
  });
});
it("discards stale notes and stops accepting an answer after a directory is revoked", async () => {
  let valid = false;
  const tool = vi.fn().mockImplementation(async (_id, input) =>
    input.tool === "validate_sources"
      ? {
          ok: true,
          sources: input.sources.map((s: object) => ({ ...s, valid })),
        }
      : { ok: true, path: "a.txt", version: "v2", text: "最新蓝色" },
  );
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest).mockResolvedValueOnce(
    reply('{"answer":"重新核对资料"}'),
  );
  const previous = {
    folderId: folder.id,
    modelId: model.id,
    messages: [{ role: "user" as const, content: "旧红色" }],
    sources: ["a.txt"],
    notes: ["旧红色"],
    sourceRecords: [
      {
        folderId: folder.id,
        folderName: folder.name,
        path: "a.txt",
        version: "v1",
        readAt: "",
      },
    ],
  };
  await requestFolderAgent(
    model,
    folder,
    "颜色",
    new AbortController().signal,
    previous,
  );
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls[0])).not.toContain(
    "旧红色",
  );
  valid = true;
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(reply('{"tool":"read_file","path":"a.txt"}'))
    .mockImplementationOnce(async () => {
      valid = false;
      return reply('{"answer":"蓝色"}');
    });
  const r = await requestFolderAgent(
    model,
    folder,
    "读取",
    new AbortController().signal,
  );
  expect(r.delivery).toBe("failed");
  expect(r.folderMemory.notes).toEqual([]);
  expect(r.sourceRecords).toEqual([]);
});

it("preserves distinct PDF pages and OCR locations in reading memory", async () => {
  const tool = vi
    .fn()
    .mockImplementation(async (_id, input) =>
      input.tool === "validate_sources"
        ? {
            ok: true,
            sources: input.sources.map((s: object) => ({ ...s, valid: true })),
          }
        : {
            ok: true,
            path: "spec.pdf",
            version: "v1",
            page: input.page,
            offset: 0,
            text: "42 cm",
            ocr: true,
            location: "PDF 第 " + input.page + " 页 · OCR",
          },
    );
  vi.stubGlobal("window", { studioDesktop: { folder: { tool } } });
  vi.mocked(modelRequest)
    .mockResolvedValueOnce(
      reply('{"tool":"read_file","path":"spec.pdf","page":1}'),
    )
    .mockResolvedValueOnce(
      reply('{"tool":"read_file","path":"spec.pdf","page":2}'),
    )
    .mockResolvedValueOnce(reply('{"answer":"尺寸42厘米，来源第2页"}'));
  const r = await requestFolderAgent(
    model,
    folder,
    "读取两页",
    new AbortController().signal,
  );
  expect(r.sourceRecords?.map((s) => s.page)).toEqual([1, 2]);
  expect(r.sourceRecords?.[1]).toMatchObject({
    ocr: true,
    location: "PDF 第 2 页 · OCR",
  });
});
