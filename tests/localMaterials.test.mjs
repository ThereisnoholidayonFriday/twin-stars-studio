import { it, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import sharp from "sharp";
import {
  createMaterialLibrary,
  parseMaterial,
} from "../desktop/local-materials.cjs";
const roots = [];
it("enumerates all files beyond the previous 250-file limit", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "studio-material-count-"),
  );
  roots.push(root);
  await Promise.all(
    Array.from({ length: 270 }, (_, index) =>
      fs.writeFile(path.join(root, `${index}.txt`), "资料"),
    ),
  );
  const library = createMaterialLibrary(),
    result = await library.scan(root);
  expect(result.files).toHaveLength(270);
  expect(result.warnings).toEqual([]);
});
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
const zip = (entries) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(entries).map(([key, value]) => [
          key,
          typeof value === "string" ? strToU8(value) : value,
        ]),
      ),
    ),
  );
it("reads Excel shared rich text, inline strings, cached numbers and image anchors without executing formulas", async () => {
  const png = await sharp({
    create: { width: 10, height: 20, channels: 3, background: "#f00" },
  })
    .png()
    .toBuffer();
  const bytes = zip({
    "xl/workbook.xml":
      '<workbook><sheets><sheet name="红光垫" r:id="r1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/sharedStrings.xml":
      '<sst><si><r><rPr><sz val="11"/></rPr><t>产品</t></r><r><t>规格</t></r></si></sst>',
    "xl/worksheets/sheet2.xml":
      '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B2"><f>1+1</f><v>2</v></c><c r="C3" t="inlineStr"><is><t>660nm</t></is></c><c r="D4"><f>WEBSERVICE("https://invalid")</f></c></row></sheetData><drawing r:id="d1"/></worksheet>',
    "xl/worksheets/_rels/sheet2.xml.rels":
      '<Relationships><Relationship Id="d1" Target="../drawings/drawing1.xml"/></Relationships>',
    "xl/drawings/drawing1.xml":
      '<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:row>4</xdr:row></xdr:from><xdr:pic><a:blip r:embed="p1"/></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>',
    "xl/drawings/_rels/drawing1.xml.rels":
      '<Relationships><Relationship Id="p1" Target="../media/image1.png"/></Relationships>',
    "xl/media/image1.png": png,
  });
  const result = await parseMaterial(bytes, "需求.xlsx");
  expect(result.content).toContain("工作表 红光垫");
  expect(result.content).toContain("A1: 产品规格");
  expect(result.content).toContain("B2: 2");
  expect(result.content).toContain("C3: 660nm");
  expect(result.content).toContain("[公式无缓存结果]");
  expect(result.content).not.toContain("https://invalid");
  expect(result.images[0].name).toContain("红光垫 · C5");
  expect(result.images[0]).toMatchObject({ width: 10, height: 20 });
});
it("reads PowerPoint pages and Word paragraphs, rejects XML entities", async () => {
  const ppt = await parseMaterial(
    zip({
      "ppt/slides/slide2.xml": "<p:sld><a:t>第二页培训内容</a:t></p:sld>",
      "ppt/slides/slide1.xml": "<p:sld><a:t>产品介绍</a:t></p:sld>",
    }),
    "培训.pptx",
  );
  expect(ppt.content.indexOf("产品介绍")).toBeLessThan(
    ppt.content.indexOf("第二页培训内容"),
  );
  const doc = await parseMaterial(
    zip({
      "word/document.xml":
        "<w:document><w:p><w:r><w:t>设计要求</w:t></w:r></w:p><w:p><w:r><w:t>主体居中</w:t></w:r></w:p></w:document>",
    }),
    "需求.docx",
  );
  expect(doc.content).toContain("设计要求\n主体居中");
  await expect(
    parseMaterial(
      zip({
        "word/document.xml":
          '<!DOCTYPE x [<!ENTITY x SYSTEM "file:///secret">]><w:p>&x;</w:p>',
      }),
      "恶意.docx",
    ),
  ).rejects.toThrow("实体");
});
it("associates WPS DISPIMG cell images with their worksheet and cell", async () => {
  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "#fff" },
  })
    .png()
    .toBuffer();
  const result = await parseMaterial(
    zip({
      "xl/workbook.xml":
        '<workbook><sheets><sheet name="图片需求" r:id="r1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row><c r="G9"><f>_xlfn.DISPIMG(&quot;ID_TEST&quot;,1)</f><v>#VALUE!</v></c></row></sheetData></worksheet>',
      "xl/cellimages.xml":
        '<etc:cellImages><etc:cellImage><xdr:pic><xdr:cNvPr name="ID_TEST"/><a:blip r:embed="r1"/></xdr:pic></etc:cellImage></etc:cellImages>',
      "xl/_rels/cellimages.xml.rels":
        '<Relationships><Relationship Id="r1" Target="media/image1.png"/></Relationships>',
      "xl/media/image1.png": png,
    }),
    "图需.xlsx",
  );
  expect(result.images[0].name).toContain("工作表 图片需求 · G9 单元格");
  expect(result.content).toContain("G9: [内嵌图片");
  expect(result.content).not.toContain("#VALUE!");
});
it('preserves numeric XML entities, rich-text spaces and multi-line cell provenance exactly once', async () => {
  const result = await parseMaterial(zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="图需" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><r><t xml:space="preserve">Keep </t></r><r><t>spaces&#10;Second&#xA;line &#xAE; &amp; literal &amp;#10;</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="F9" t="s"><v>0</v></c><c r="G9" t="inlineStr"><is><t>next cell</t></is></c></row></sheetData></worksheet>',
  }), '图需.xlsx', { fullText: true });
  expect(result.content).toContain('F9: Keep spaces\nSecond\nline ® & literal &#10; | G9: next cell');
  const cell = result.locations.find(row => row.label === '工作表 图需 · F9');
  expect(result.content.slice(cell.offset, cell.end)).toBe('F9: Keep spaces\nSecond\nline ® & literal &#10;');
  expect(result.locations.find(row => row.label.endsWith('G9')).offset).toBe(cell.end);
});
it("converts TIFF for vision without altering the original, caps reading image dimensions", async () => {
  const source = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: "#f00" },
  })
    .tiff()
    .toBuffer();
  const before = Buffer.from(source);
  const result = await parseMaterial(source, "参考.tif");
  expect(source.equals(before)).toBe(true);
  expect(result.images[0]).toMatchObject({
    width: 2048,
    height: 1024,
    originalWidth: 3000,
    originalHeight: 1500,
  });
  expect(result.images[0].source).toMatch(/^data:image\/jpeg;base64,/);
});
it("only reads files from the selected session and invalidates previous selections", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "studio-material-test-"),
  );
  roots.push(root);
  await fs.mkdir(path.join(root, "资料"));
  await fs.writeFile(path.join(root, "资料", "hello.txt"), "真实文件内容");
  await fs.writeFile(path.join(root, "unsupported.exe"), "unused");
  const library = createMaterialLibrary(),
    first = await library.scan(root);
  const file = first.files.find((file) => file.name === "hello.txt");
  expect((await library.read(first.session, file.id)).content).toBe(
    "真实文件内容",
  );
  await expect(library.read(first.session, "../hello.txt")).rejects.toThrow(
    "失效",
  );
  await expect(
    library.read(
      first.session,
      first.files.find((file) => file.name === "unsupported.exe").id,
    ),
  ).rejects.toThrow("失效");
  await library.scan(root);
  await expect(library.read(first.session, file.id)).rejects.toThrow("失效");
});
