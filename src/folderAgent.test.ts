import { it, expect, vi, afterEach } from "vitest";
import { requestFolderAgent, parseFolderAction } from "./folderAgent";
import { modelRequest } from "./modelApi";
import type { ModelConfig } from "./types";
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
  const tool = vi
    .fn()
    .mockResolvedValue({ ok: true, text: "批次编号RZ-010", images: [] });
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
  expect(tool).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(vi.mocked(modelRequest).mock.calls.at(-1))).toContain(
    "批次编号RZ-010",
  );
});
it("sends only the opened image and rejects commands outside the allowlist", async () => {
  const tool = vi
    .fn()
    .mockResolvedValue({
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
