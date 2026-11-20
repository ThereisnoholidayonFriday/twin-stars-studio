import { it, expect, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { readBrandDocument } from "../desktop/brand-documents.cjs";
import { parseMaterial } from "../desktop/local-materials.cjs";

it("parses actual uploaded PPTX text, including the last slide, and reports preview limitations", async () => {
  const source = zipSync({
    "ppt/slides/slide1.xml": strToU8(
      '<p:sld xmlns:p="p" xmlns:a="a"><a:t>Brand heading 24pt</a:t></p:sld>',
    ),
    "ppt/slides/slide2.xml": strToU8(
      '<p:sld xmlns:p="p" xmlns:a="a"><a:t>Primary color #123456</a:t></p:sld>',
    ),
  });
  const result = await readBrandDocument({
    name: "Brand.pptx",
    sourceData: Buffer.from(source).toString("base64"),
  }, (bytes, name, options) => parseMaterial(bytes, name, { ...options, renderOffice: false }));
  expect(result.content).toContain("24pt");
  expect(result.content).toContain("#123456");
  expect(result.content).toContain("幻灯片 2");
  expect(Array.isArray(result.warnings)).toBe(true);
  expect(result.locations.some(location => location.label === '幻灯片 2')).toBe(true);
});
it("accepts uploaded bytes only and rejects unsupported, empty or invalid payloads", async () => {
  const parse = vi.fn();
  await expect(
    readBrandDocument({ name: "read.exe", sourceData: "YQ==" }, parse),
  ).rejects.toThrow("品牌手册支持");
  await expect(
    readBrandDocument({ name: "Brand.pdf", path: "C:\\secret.pdf" }, parse),
  ).rejects.toThrow("内容无效");
  await expect(
    readBrandDocument({ name: "Brand.pdf", sourceData: "" }, parse),
  ).rejects.toThrow("为空");
  await expect(
    readBrandDocument({ name: "Brand.pdf", sourceData: "../arbitrary" }, parse),
  ).rejects.toThrow("内容无效");
  expect(parse).not.toHaveBeenCalled();
});
it("returns PDF pages and warnings from the native reader without inventing content", async () => {
  const parse = vi
    .fn()
    .mockResolvedValue({
      content: "Brand.pdf 第 2 页：留白 12px",
      images: [
        { name: "page 2", source: "data:image/png;base64,AA==", width: 100 },
      ],
      warnings: ["OCR confidence low"],
    });
  const result = await readBrandDocument(
    {
      name: "Brand.pdf",
      sourceData: Buffer.from("%PDF-fixture").toString("base64"),
    },
    parse,
  );
  expect(parse).toHaveBeenCalledWith(Buffer.from("%PDF-fixture"), "Brand.pdf", {
    renderOffice: true,
    fullText: true,
    ocrEnabled: false,
    readImages: true,
    recognizeImage: undefined,
  });
  expect(result.content).toContain("留白 12px");
  expect(result.images).toEqual([
    { name: "page 2", source: "data:image/png;base64,AA==" },
  ]);
  expect(result.warnings).toEqual(["OCR confidence low"]);
});
