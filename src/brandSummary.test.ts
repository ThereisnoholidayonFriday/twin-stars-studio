import { beforeEach, expect, it, vi } from "vitest";
import type { DocumentAsset, ModelConfig } from "./types";
vi.mock("./modelApi", () => ({
  modelIsImage: (model: ModelConfig) => model.category === "image",
  modelRequest: vi.fn(),
}));
vi.mock("./studioServices", () => ({ studioCall: vi.fn() }));
import { modelRequest } from "./modelApi";
import { adoptBrandSummary, parseBrandConclusions, summarizeBrandDocuments } from "./brandSummary";
import { createBrand } from "./brandLibrary";
import { brandDocumentVersions, brandSummaryOutdated } from "./brandProvenance";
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
    text: JSON.stringify({ rules: [] }),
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
  expect(modelRequest).toHaveBeenCalledTimes(2);
  expect(
    vi.mocked(modelRequest).mock.calls[1][2]?.messages?.[1].content,
  ).toContain("TAIL-FACT");
  expect(result.sourceDocumentIds).toEqual([document.id]);
  expect(result.sourceVersions).toEqual(brandDocumentVersions([document]));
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
  expect(result.warnings.join(" ")).not.toContain("未分析");
  expect(calls).toHaveLength(2);
});

it("validates actual quotes and preserves all conflicting rules without a lossy second model merge", async () => {
  vi.mocked(modelRequest).mockImplementation(async (_model, _task, input) => {
    const content = input?.messages?.[1].content || "";
    const packet = JSON.parse(content.slice(content.indexOf("[")))[0];
    const quote = packet.content.includes("左对齐") ? "标题必须左对齐。" : "标题必须居中。";
    return { ok: true, elapsedMs: 1, checkedAt: "now", text: JSON.stringify({ rules: [{ section: "layout", origin: "document", text: "模型不应把明确要求改写为任意对齐", sources: [{ sourceId: packet.sourceId, quote }] }] }) };
  });
  const result = await summarizeBrandDocuments([document, { ...document, id: "second", name: "New.pdf", storageKey: "second" }], model, new AbortController().signal, vi.fn(), async doc => ({ content: doc.id === document.id ? "标题必须左对齐。" : "标题必须居中。", images: [], warnings: [] }));
  expect(result.rules).toHaveLength(2);
  expect(result.layout).toContain("标题必须左对齐。");
  expect(result.layout).toContain("标题必须居中。");
  expect(result.layout).not.toContain("任意对齐");
  expect(modelRequest).toHaveBeenCalledTimes(2);
});

it("adopts only chosen sections, preserves user edits, and rejects a replaced original even with the same document id", () => {
  const brand = { ...createBrand("A"), brandDocuments: [document], brandGuidance: { fonts: "", icons: "", layout: "用户选择右对齐", colors: "旧颜色" }, brandRuleRevisions: { layout: { text: "用户选择右对齐", updatedAt: "2026-11-09T00:00:00Z" } } };
  const draft = { documents: [document], sourceDocumentIds: [document.id], sourceVersions: brandDocumentVersions([document]), modelId: model.id, generatedAt: "2026-11-09T00:00:00Z", warnings: [], rules: [], layout: "文档写左对齐", colors: "新颜色" };
  const patch = adoptBrandSummary(brand, draft, { layout: false, colors: true });
  expect(patch.brandGuidance?.layout).toBe("用户选择右对齐");
  expect(patch.brandGuidance?.colors).toBe("新颜色");
  expect(patch.brandRuleRevisions?.layout).toEqual(brand.brandRuleRevisions.layout);
  expect(brand.brandGuidance.colors).toBe("旧颜色");
  expect(() => adoptBrandSummary({ ...brand, brandDocuments: [{ ...document, storageKey: "updated" }] }, draft, { layout: true, colors: true })).toThrow("已变更");
});

it("keeps unselected section provenance and refuses a zero-section adoption", () => {
  const oldDocument = { ...document, storageKey: "old-manual" };
  const oldVersion = brandDocumentVersions([oldDocument]);
  const oldRule = { id: "old-colors", section: "colors" as const, origin: "document" as const, text: "#112233", sources: [{ sourceId: "manual:text:0", documentId: document.id, documentName: document.name, kind: "text" as const, version: oldVersion.manual, storageKey: oldDocument.storageKey, locator: "第1行", quote: "#112233" }] };
  const brand = { ...createBrand("A"), brandDocuments: [document], brandGuidance: { fonts: "", icons: "", layout: "old layout", colors: "#112233" }, brandSummary: { modelId: "old-model", generatedAt: "2026-11-08T00:00:00Z", sourceDocumentIds: [document.id], sourceVersions: oldVersion, warnings: [], rules: [oldRule] } };
  const draft = { documents: [document], sourceDocumentIds: [document.id], sourceVersions: brandDocumentVersions([document]), modelId: "new-model", generatedAt: "2026-11-09T00:00:00Z", warnings: [], rules: [{ ...oldRule, id: "new-colors", text: "#445566", sources: [{ ...oldRule.sources[0], quote: "#445566", version: brandDocumentVersions([document]).manual, storageKey: document.storageKey }] }, { ...oldRule, id: "new-layout", section: "layout" as const, text: "24pt", sources: [{ ...oldRule.sources[0], quote: "24pt", version: brandDocumentVersions([document]).manual, storageKey: document.storageKey }] }], layout: "24pt", colors: "#445566" };
  const patch = adoptBrandSummary(brand, draft, { layout: true, colors: false });
  expect(patch.brandGuidance?.colors).toBe("#112233");
  expect(patch.brandRuleRevisions?.colors).toBeUndefined();
  expect(patch.brandSummary?.rules?.find(rule => rule.section === "colors")).toEqual(oldRule);
  expect(patch.brandSummary?.rules?.find(rule => rule.id === "new-colors")).toBeUndefined();
  expect(patch.brandSummary?.sectionSources?.colors?.modelId).toBe("old-model");
  expect(patch.brandSummary?.sectionSources?.layout?.modelId).toBe("new-model");
  expect(brandSummaryOutdated([document], patch.brandSummary, "colors")).toBe(true);
  expect(brandSummaryOutdated([document], patch.brandSummary, "layout")).toBe(false);
  expect(() => adoptBrandSummary(brand, draft, { layout: false, colors: false })).toThrow("至少选择");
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
