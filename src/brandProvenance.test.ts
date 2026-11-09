import { expect, it } from "vitest";
import { brandDocumentVersion, brandDocumentVersions, brandSummaryOutdated, combineBrandRules, mergeBrandManuals, parseBrandRules, type BrandSourcePacket } from "./brandProvenance";
import type { DocumentAsset } from "./types";

const manual: DocumentAsset = { id: "manual", name: "规范.pdf", size: 10, type: "application/pdf", storageKey: "v1-original", status: "attached" };
const packet: BrandSourcePacket = {
  sourceId: "manual:text:100", documentId: "manual", documentName: manual.name,
  version: brandDocumentVersion(manual), kind: "text", locator: "文字 101–120",
  storageKey: manual.storageKey, start: 100, end: 120, content: "前文。标题字号必须为 24 pt。后文。",
};
const response = (patch: Record<string, unknown> = {}) => JSON.stringify({ rules: [{
  section: "layout", origin: "document", text: "标题采用 30 pt", sources: [{ sourceId: packet.sourceId, quote: "标题字号必须为 24 pt。" }], ...patch,
}] });

it("pins an immutable file identity while ignoring its extracted text cache", () => {
  const summary = { sourceDocumentIds: [manual.id], sourceVersions: brandDocumentVersions([manual]) };
  expect(brandSummaryOutdated([{ ...manual, status: "parsed", content: "new parsed cache" }], summary)).toBe(false);
  expect(brandSummaryOutdated([{ ...manual, storageKey: "new-original" }], summary)).toBe(true);
  expect(brandSummaryOutdated([], summary)).toBe(true);
  expect(brandSummaryOutdated([manual], { sourceDocumentIds: [manual.id] })).toBe(true);
  const text = { ...manual, storageKey: undefined, content: "before" };
  expect(brandDocumentVersion(text)).not.toBe(brandDocumentVersion({ ...text, content: "after!" }));
});

it("replaces a same-path manual without deleting original bytes or conflating different folders", () => {
  const previous = { ...manual, relativePath: "品牌A/规范.pdf" };
  const incoming = { ...manual, id: "new", storageKey: "v2-original", relativePath: "品牌A\\规范.pdf" };
  const other = { ...incoming, id: "other", relativePath: "品牌B/规范.pdf" };
  const result = mergeBrandManuals([previous], [incoming, other]);
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({ id: manual.id, storageKey: "v2-original" });
  expect(previous.storageKey).toBe("v1-original");
  expect(result[1]).toBe(other);
});

it("uses the actual exact quote, file version and absolute text position instead of model-invented metadata", () => {
  const rule = parseBrandRules(response(), [packet])[0];
  expect(rule.text).toBe("标题字号必须为 24 pt。");
  expect(rule.sources[0]).toMatchObject({ storageKey: "v1-original", start: 103, end: 117, locator: packet.locator });
  expect(rule.sources[0]).not.toHaveProperty("content");
});

it("rejects unknown sources, changed or absent quotes, and image observations posing as written requirements", () => {
  expect(() => parseBrandRules(response({ sources: [{ sourceId: "invented", quote: "x" }] }), [packet])).toThrow("未提供");
  expect(() => parseBrandRules(response({ sources: [{ sourceId: packet.sourceId, quote: "标题字号必须为 30 pt。" }] }), [packet])).toThrow("不符");
  expect(() => parseBrandRules(response({ sources: [{ sourceId: packet.sourceId }] }), [packet])).toThrow("原文摘录");
  expect(() => parseBrandRules(response(), [{ ...packet, kind: "image" }])).toThrow("AI 解释");
  expect(() => parseBrandRules('{"layout":"无出处结论","colors":"无出处"}', [packet])).toThrow("rules");
});

it("keeps visual interpretation separate and merges duplicates without dropping independent sources or conflicting rules", () => {
  const image = { ...packet, sourceId: "manual:image:0", kind: "image" as const, content: undefined };
  const visual = parseBrandRules(response({ origin: "ai", text: "示例页面留白较多", sources: [{ sourceId: image.sourceId }] }), [image])[0];
  expect(visual.origin).toBe("ai");
  expect(visual.sources[0].quote).toBeUndefined();
  const rule = parseBrandRules(response(), [packet])[0];
  const other = { ...rule, id: "other", sources: [{ ...rule.sources[0], documentId: "second", sourceId: "second:text:0" }] };
  const conflict = { ...rule, id: "conflict", text: "字号为 32 pt" };
  const combined = combineBrandRules([rule, other, conflict, visual]);
  expect(combined).toHaveLength(3);
  expect(combined[0].sources).toHaveLength(2);
  expect(rule.sources).toHaveLength(1);
});
