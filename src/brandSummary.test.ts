import { beforeEach, expect, it, vi } from "vitest";
import type { DocumentAsset, ModelConfig } from "./types";
vi.mock("./modelApi", () => ({
  modelIsImage: (model: ModelConfig) => model.category === "image",
  modelRequest: vi.fn(),
}));
vi.mock("./studioServices", () => ({ studioCall: vi.fn() }));
import { modelRequest } from "./modelApi";
import { parseBrandConclusions, summarizeBrandDocuments } from "./brandSummary";
const model: ModelConfig = {
  id: "reader",
  name: "Reader",
  provider: "Custom",
  baseUrl: "https://model.example",
  modelId: "reader-1",
  capabilities: ["chat"],
  status: "unverified",
  concurrency: 1,
};
const document: DocumentAsset = {
  id: "manual",
  name: "Brand.pdf",
  type: "application/pdf",
  size: 100,
  status: "attached",
  storageKey: "manual-store",
};
const conclusions = {
  layout: "Brand.pdf 第 1 页：标题左对齐。",
  colors: "Brand.pdf 第 2 页：主色 #112233。",
};
beforeEach(() => {
  vi.mocked(modelRequest).mockReset();
  vi.mocked(modelRequest).mockResolvedValue({
    ok: true,
    elapsedMs: 1,
    checkedAt: "now",
    text: JSON.stringify(conclusions),
  });
});
it("accepts structured conclusions and rejects fabricated fallback or incomplete output", () => {
  expect(
    parseBrandConclusions("```json\n" + JSON.stringify(conclusions) + "\n```"),
  ).toEqual(conclusions);
  expect(() => parseBrandConclusions("Here is a summary")).toThrow("完整");
  expect(() => parseBrandConclusions('{"layout":"x"}')).toThrow("缺失");
  expect(() => parseBrandConclusions('{"layout":"","colors":""}')).toThrow(
    "缺失",
  );
});
it("reads every text chunk, preserves provenance and exposes uninspected images", async () => {
  const read = vi
    .fn()
    .mockResolvedValue({
      content: "x".repeat(23000) + "TAIL-FACT",
      images: [{ name: "page 1", source: "data:image/png;base64,AA==" }],
      warnings: ["OCR confidence low"],
    });
  const result = await summarizeBrandDocuments(
    [document],
    model,
    new AbortController().signal,
    vi.fn(),
    read,
  );
  expect(read).toHaveBeenCalledWith(document, expect.any(AbortSignal));
  expect(modelRequest).toHaveBeenCalledTimes(3);
  expect(
    vi.mocked(modelRequest).mock.calls[1][2]?.messages?.[1].content,
  ).toContain("TAIL-FACT");
  expect(result.sourceDocumentIds).toEqual([document.id]);
  expect(result.documents[0].status).toBe("parsed");
  expect(result.warnings.join(" ")).toContain("未分析");
  expect(result.warnings.join(" ")).toContain("OCR confidence low");
  expect(document.status).toBe("attached");
});
it("sends all visual pages to a vision model in bounded groups", async () => {
  const images = Array.from({ length: 5 }, (_, i) => ({
    name: `Brand.pdf 第 ${i + 1} 页`,
    source: `data:image/png;base64,page${i}`,
  }));
  const result = await summarizeBrandDocuments(
    [document],
    { ...model, category: "image", capabilities: ["text", "vision", "image", "edit"] },
    new AbortController().signal,
    vi.fn(),
    async () => ({ content: "", images, warnings: [] }),
  );
  const calls = vi.mocked(modelRequest).mock.calls;
  expect(calls[0][2]?.messages?.[1].images).toHaveLength(4);
  expect(calls[1][2]?.messages?.[1].images).toEqual([images[4].source]);
  expect(calls[1][2]?.messages?.[1].content).toContain("第 5 页");
  expect(result.warnings).toEqual([]);
});
it("stops on parse failure, model error, truncation, and cancellation without a pretend summary", async () => {
  const read = async () => ({
    content: "font rules",
    images: [],
    warnings: [],
  });
  await expect(
    summarizeBrandDocuments(
      [document],
      model,
      new AbortController().signal,
      vi.fn(),
      async () => {
        throw new Error("bad PDF");
      },
    ),
  ).rejects.toThrow("bad PDF");
  expect(modelRequest).not.toHaveBeenCalled();
  vi.mocked(modelRequest).mockResolvedValueOnce({
    ok: false,
    elapsedMs: 1,
    checkedAt: "now",
    error: "Invalid API key",
  });
  await expect(
    summarizeBrandDocuments(
      [document],
      model,
      new AbortController().signal,
      vi.fn(),
      read,
    ),
  ).rejects.toThrow("Invalid API key");
  vi.mocked(modelRequest).mockResolvedValueOnce({
    ok: true,
    elapsedMs: 1,
    checkedAt: "now",
    outputTruncated: true,
    text: JSON.stringify(conclusions),
  });
  await expect(
    summarizeBrandDocuments(
      [document],
      model,
      new AbortController().signal,
      vi.fn(),
      read,
    ),
  ).rejects.toThrow("输出限制");
  const abort = new AbortController();
  abort.abort();
  await expect(
    summarizeBrandDocuments([document], model, abort.signal, vi.fn(), read),
  ).rejects.toThrow();
});
