import { it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { zipSync, strToU8 } from "fflate";
import { createFolderReader } from "../desktop/folder-reader.cjs";
import { parseMaterial } from "../desktop/local-materials.cjs";
import { pdfFixture } from "../desktop/document-fixture.cjs";
import { createRequire } from 'node:module';
const { configureOcr, createGlmOcr } = createRequire(import.meta.url)('../desktop/glm-ocr.cjs');
const fixtures = [];
let request;
beforeEach(() => {
  request = vi.fn(async (_, options) => {
    expect(JSON.parse(options.body).file).toMatch(/^data:image\/png;base64,/);
    return new Response(JSON.stringify({ md_results: '产品包装尺寸 42 cm' }));
  });
  configureOcr(createGlmOcr({ getKey: () => 'fixture-key', fetch: (...args) => request(...args) }));
});
afterEach(async () => {
  for (const { reader, root } of fixtures.splice(0)) {
    await reader.close();
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
  configureOcr(createGlmOcr());
});
async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "studio-docs-"));
  const dir = path.join(root, "files"),
    profile = path.join(root, "profile");
  await fs.mkdir(dir);
  const reader = createFolderReader(profile);
  fixtures.push({ reader, root });
  const folder = await reader.grant(dir, "p");
  return { reader, dir, profile, id: folder.id };
}
it("reads PDF pages, locates search results, and renders the actual source page", async () => {
  const { reader, dir, id } = await setup();
  await fs.writeFile(path.join(dir, "spec.pdf"), pdfFixture());
  const hit = (
    await reader.tool(id, { tool: "search_content", query: "42 cm" }, "p")
  ).matches[0];
  expect(hit).toMatchObject({ page: 2, location: "PDF 第 2 页" });
  const page = await reader.tool(
    id,
    { tool: "read_file", path: "spec.pdf", page: 2 },
    "p",
  );
  expect(page.text).toContain("42 cm");
  expect(page).toMatchObject({ pageCount: 2, nextPage: null });
  const preview = await reader.tool(
    id,
    { tool: "open_image", path: "spec.pdf", page: 2 },
    "p",
  );
  expect(preview.image).toMatch(/^data:image\/png;base64,/);
  await expect(
    reader.tool(id, { tool: "read_file", path: "spec.pdf", page: 3 }, "p"),
  ).rejects.toThrow("页码");
}, 30000);
it("renders a scanned PDF for GLM OCR, caches results across restart, searches OCR and revokes its cache", async () => {
  const { reader, dir, profile, id } = await setup();
  await fs.writeFile(path.join(dir, "scan.pdf"), pdfFixture({ scan: true }));
  const result = await reader.tool(
    id,
    { tool: "read_file", path: "scan.pdf", page: 2 },
    "p",
  );
  expect(result.ocr).toBe(true);
  expect(result.text).toContain("42");
  expect(result.text).toMatch(/包装|产品|尺寸/);
  const hit = (
    await reader.tool(id, { tool: "search_content", query: "42" }, "p")
  ).matches[0];
  expect(hit.page).toBe(2);
  expect(
    (
      await reader.tool(
        id,
        { tool: "search_content", query: "specification" },
        "p",
      )
    ).matches[0].page,
  ).toBe(1);
  await reader.close();
  const resumed = createFolderReader(profile);
  fixtures.push({ reader: resumed, root: path.join(profile, "unused") });
  expect(
    (
      await resumed.tool(
        id,
        { tool: "read_file", path: "scan.pdf", page: 2 },
        "p",
      )
    ).cached,
  ).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  await resumed.manage(id, { action: "revoke", scope: "p" });
  await expect(
    fs.access(path.join(profile, "folder-documents", id)),
  ).rejects.toThrow();
  await expect(
    resumed.tool(id, { tool: "read_file", path: "scan.pdf", page: 2 }, "p"),
  ).rejects.toThrow("关联");
}, 60000);
it("keeps text past 40000 characters and returns bounded portions with locations", async () => {
  const { reader, dir, id } = await setup();
  await fs.writeFile(
    path.join(dir, "long.txt"),
    "第一行\n" + "a".repeat(70000) + "\n最终尺寸42",
  );
  const result = await reader.tool(
    id,
    { tool: "read_file", path: "long.txt", offset: 69900 },
    "p",
  );
  expect(result.text).toContain("最终尺寸42");
  expect(result.totalCharacters).toBeGreaterThan(70000);
  const hit = (
    await reader.tool(id, { tool: "search_content", query: "最终尺寸" }, "p")
  ).matches[0];
  expect(hit.location).toBe("第 3 行");
});
it("preserves Word paragraph/table order and uses actual presentation order for slide/image locations", async () => {
  const zip = (o) =>
    Buffer.from(
      zipSync(
        Object.fromEntries(Object.entries(o).map(([k, v]) => [k, strToU8(v)])),
      ),
    );
  const word = await parseMaterial(
    zip({
      "word/document.xml":
        "<w:document><w:body><w:p><w:r><w:t>先</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>中</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>后</w:t></w:r></w:p></w:body></w:document>",
    }),
    "a.docx",
    { fullText: true, lazyImages: true },
  );
  expect(word.content).toContain("先\n中\n后");
  expect(word.locations[2].label).toBe("段落 3");
  const ppt = await parseMaterial(
    zip({
      "ppt/presentation.xml":
        '<p:presentation><p:sldIdLst><p:sldId r:id="b"/><p:sldId r:id="a"/></p:sldIdLst></p:presentation>',
      "ppt/_rels/presentation.xml.rels":
        '<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/></Relationships>',
      "ppt/slides/slide1.xml": "<p:sld><a:t>尾页</a:t></p:sld>",
      "ppt/slides/slide2.xml": "<p:sld><a:t>首页</a:t></p:sld>",
    }),
    "a.pptx",
    { fullText: true, lazyImages: true },
  );
  expect(ppt.content).toContain("幻灯片 1\n首页");
  expect(ppt.content).toContain("幻灯片 2\n尾页");
});

it("lists embedded images lazily with stable indices and only decodes a requested thumbnail", async () => {
  const { reader, dir, id } = await setup();
  const sharp = (await import("sharp")).default;
  const image = await sharp({
    create: { width: 700, height: 400, channels: 3, background: "#08f" },
  })
    .png()
    .toBuffer();
  const entries = {
    "word/document.xml": strToU8(
      '<w:document><w:p><w:r><w:t>产品</w:t><a:blip r:embed="pic"/></w:r></w:p></w:document>',
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<Relationships><Relationship Id="pic" Target="media/image0.png"/></Relationships>',
    ),
  };
  for (let i = 0; i < 105; i++)
    entries["word/media/image" + i + ".png"] = image;
  const bytes = Buffer.from(zipSync(entries));
  const parsed = await parseMaterial(bytes, "images.docx", {
    fullText: true,
    lazyImages: true,
  });
  expect(parsed.images).toHaveLength(105);
  expect(parsed.images[0].source).toBeUndefined();
  expect(parsed.images[0].location).toBe("段落 1");
  await fs.writeFile(path.join(dir, "images.docx"), bytes);
  const list = await reader.tool(
    id,
    { tool: "read_file", path: "images.docx", imageOffset: 80 },
    "p",
  );
  expect(list.images).toHaveLength(25);
  expect(list.images[0].index).toBe(80);
  const thumb = await reader.tool(
    id,
    {
      tool: "open_image",
      path: "images.docx",
      imageIndex: 104,
      thumbnail: true,
    },
    "p",
  );
  expect(thumb.width).toBe(320);
  expect(thumb).toMatchObject({ ocr: true, engine: 'glm-ocr', text: '产品包装尺寸 42 cm' });
  const text = await reader.tool(id, { tool: 'read_file', path: 'images.docx', imageIndex: 104 }, 'p');
  expect(text.cached).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});
it("reports damaged PDF instead of marking it read", async () => {
  const { reader, dir, id } = await setup();
  await fs.writeFile(path.join(dir, "broken.pdf"), "not pdf");
  await expect(
    reader.tool(id, { tool: "read_file", path: "broken.pdf" }, "p"),
  ).rejects.toThrow("损坏");
});

it("does not return or keep an OCR result after its directory is revoked mid-read", async () => {
  let started;
  const submitted = new Promise(resolve => { started = resolve; });
  request.mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    started();
  }));
  const { reader, dir, id, profile } = await setup();
  await fs.writeFile(path.join(dir, "scan.pdf"), pdfFixture({ scan: true }));
  const reading = reader.tool(
    id,
    { tool: "read_file", path: "scan.pdf", page: 2 },
    "p",
  );
  const result = reading.then(
    () => "resolved",
    () => "rejected",
  );
  await submitted;
  await reader.manage(id, { action: "revoke", scope: "p" });
  expect(await result).toBe("rejected");
  await expect(
    fs.access(path.join(profile, "folder-documents", id)),
  ).rejects.toThrow();
}, 30000);

it("defaults mixed/text pages to GLM OCR and invalidates it when the source changes", async () => {
  const { reader, dir, id } = await setup(),
    file = path.join(dir, "mixed.pdf");
  await fs.writeFile(file, pdfFixture());
  const first = await reader.tool(
    id,
    { tool: "read_file", path: "mixed.pdf", page: 1 },
    "p",
  );
  expect(first.ocr).toBe(true);
  expect(
    (
      await reader.tool(
        id,
        { tool: "read_file", path: "mixed.pdf", page: 1 },
        "p",
      )
    ).cached,
  ).toBe(true);
  await fs.writeFile(
    file,
    Buffer.concat([pdfFixture(), Buffer.from("\n% changed")]),
  );
  const changed = await reader.tool(
    id,
    { tool: "read_file", path: "mixed.pdf", page: 1 },
    "p",
  );
  expect(changed.ocr).toBe(true);
  expect(changed.nativeText).toContain("specification");
  expect(request).toHaveBeenCalledTimes(2);
}, 30000);
