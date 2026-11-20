const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { strFromU8 } = require("fflate");
const { XMLParser } = require("fast-xml-parser");
const sharp = require("sharp");
const { extra, parseExtra, officePreview } = require('./material-formats.cjs');
const { fileSizeIssue, assertMaterialSize } = require('./material-limits.cjs');
const { officeArchive } = require('./office-archive.cjs');
const IMAGE = /\.(png|jpe?g|webp|tiff?|bmp|gif)$/i;
const OFFICE = /\.(xlsx|pptx|docx)$/i;
const OFFICE_TEXT_VERSION = 'office-xml-text-1';
const TEXT = /\.(txt|md|csv|json|ya?ml)$/i;
const FONT = /\.(otf|ttf)$/i;
const supported = (name) =>
  IMAGE.test(name) || OFFICE.test(name) || TEXT.test(name) || FONT.test(name) || extra.test(name);
const array = (value) =>
  value == null ? [] : Array.isArray(value) ? value : [value];
const xml = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  processEntities: true,
  // Enable numeric XML references without adding HTML named entities. This
  // also preserves a literal &amp;#10; as text rather than decoding it twice.
  htmlEntities: {},
  trimValues: false,
});
function plain(value) {
  if (value == null) return "";
  if (typeof value !== "object") return String(value);
  return Object.entries(value)
    .filter(([key]) => !key.startsWith("@_"))
    .map(([, item]) => array(item).map(plain).join(""))
    .join("");
}
function texts(value, target) {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === target
      ? array(item).map(plain)
      : array(item).flatMap((child) => texts(child, target)),
  );
}
function parseXml(bytes) {
  const source = strFromU8(bytes || new Uint8Array());
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error("不支持含外部实体的文档。");
  return xml.parse(source);
}
function relationships(entries, part) {
  const dir = path.posix.dirname(part);
  const rel = path.posix.join(
    dir,
    "_rels",
    path.posix.basename(part) + ".rels",
  );
  return Object.fromEntries(
    array(parseXml(entries[rel])?.Relationships?.Relationship)
      .filter((item) => item["@_TargetMode"] !== "External")
      .map((item) => [
        item["@_Id"],
        path.posix.normalize(path.posix.join(dir, item["@_Target"] || "")),
      ]),
  );
}
function mediaLocations(entries) {
  const labels = new Map();
  const add = (media, label) => {
    if (media) labels.set(media, [...(labels.get(media) || []), label]);
  };
  const workbook = parseXml(entries["xl/workbook.xml"]);
  const bookRels = relationships(entries, "xl/workbook.xml");
  const cellImageRels = relationships(entries, "xl/cellimages.xml");
  const cellImages = new Map(
    array(
      parseXml(entries["xl/cellimages.xml"])?.["etc:cellImages"]?.[
        "etc:cellImage"
      ],
    ).map((item) => [
      texts(item, "@_name")[0],
      cellImageRels[texts(item, "@_r:embed")[0]],
    ]),
  );
  for (const sheet of array(workbook?.workbook?.sheets?.sheet)) {
    const part = bookRels[sheet["@_r:id"]];
    if (!part) continue;
    const sheetXml = parseXml(entries[part]);
    for (const row of array(sheetXml?.worksheet?.sheetData?.row)) {
      for (const cell of array(row.c)) {
        const formula = plain(cell.f);
        const imageId = formula.match(/(?:_xlfn\.)?DISPIMG\("([^"]+)"/i)?.[1];
        if (imageId)
          add(
            cellImages.get(imageId),
            `工作表 ${sheet["@_name"]} · ${cell["@_r"]} 单元格`,
          );
      }
    }
    const rels = relationships(entries, part);
    for (const drawing of array(sheetXml?.worksheet?.drawing)) {
      const drawingPart = rels[drawing["@_r:id"]];
      if (!drawingPart) continue;
      const drawingXml = parseXml(entries[drawingPart]);
      const drawingRels = relationships(entries, drawingPart);
      const root = drawingXml["xdr:wsDr"] || drawingXml.wsDr;
      for (const anchor of [
        ...array(root?.["xdr:twoCellAnchor"]),
        ...array(root?.["xdr:oneCellAnchor"]),
      ]) {
        const from = anchor["xdr:from"],
          column = Number(from?.["xdr:col"] || 0),
          row = Number(from?.["xdr:row"] || 0) + 1;
        let n = column + 1,
          letters = "";
        while (n > 0) {
          n--;
          letters = String.fromCharCode(65 + (n % 26)) + letters;
          n = Math.floor(n / 26);
        }
        for (const id of texts(anchor, "@_r:embed"))
          add(
            drawingRels[id],
            `工作表 ${sheet["@_name"]} · ${letters}${row} 附近`,
          );
      }
    }
  }
  for (const [index, part] of slideParts(entries).entries()) {
    const page = index + 1,
      rels = relationships(entries, part);
    for (const id of texts(parseXml(entries[part]), "@_r:embed"))
      add(rels[id], `幻灯片 ${page}`);
  }
  const wordRels = relationships(entries, "word/document.xml");
  wordParagraphs(entries).forEach((paragraph, index) => {
    for (const id of texts(paragraph, "@_r:embed"))
      add(wordRels[id], `段落 ${index + 1}`);
  });
  return labels;
}
function slideParts(entries) {
  const rels = relationships(entries, "ppt/presentation.xml");
  const ordered = array(
    parseXml(entries["ppt/presentation.xml"])?.["p:presentation"]?.[
      "p:sldIdLst"
    ]?.["p:sldId"],
  )
    .map((s) => rels[s["@_r:id"]])
    .filter((p) => p && entries[p]);
  return ordered.length
    ? ordered
    : Object.keys(entries)
        .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}
function wordParagraphs(entries) {
  // Preserve document order, including paragraphs inside table cells.
  const source = strFromU8(entries["word/document.xml"] || new Uint8Array());
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error("不支持含外部实体的文档。");
  return [...source.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].map((m) =>
    parseXml(Buffer.from(m[0])),
  );
}
function officeText(entries, extension) {
  const parse = (name) => {
    const source = strFromU8(entries[name] || new Uint8Array());
    if (/<!DOCTYPE|<!ENTITY/i.test(source))
      throw new Error("不支持含外部实体的文档。");
    return xml.parse(source);
  };
  if (extension === ".xlsx") {
    const strings = array(parse("xl/sharedStrings.xml")?.sst?.si).map((item) =>
      texts(item, "t").join(""),
    );
    const sheets = array(parse("xl/workbook.xml")?.workbook?.sheets?.sheet);
    const relations = relationships(entries, "xl/workbook.xml");
    const sheetNames = new Map(
      sheets.map((sheet) => [relations[sheet["@_r:id"]], sheet["@_name"]]),
    );
    return Object.keys(entries)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
      .map((name, index) => {
        const rows = array(parse(name)?.worksheet?.sheetData?.row)
          .map((row) =>
            array(row.c)
              .map((cell) => {
                let value =
                  cell["@_t"] === "s"
                    ? strings[Number(plain(cell.v))]
                    : cell["@_t"] === "inlineStr"
                      ? plain(cell.is)
                      : plain(cell.v);
                if (cell.f && !value) value = "[公式无缓存结果]";
                if (/DISPIMG\(/i.test(plain(cell.f)))
                  value = "[内嵌图片，见同名单元格的图片引用]";
                return value ? `${cell["@_r"] || ""}: ${value}` : "";
              })
              .filter(Boolean)
              .join(" | "),
          )
          .filter(Boolean);
        return `工作表 ${sheetNames.get(name) || name}\n${rows.join("\n")}`;
      })
      .join("\n\n");
  }
  if (extension === ".pptx")
    return slideParts(entries)
      .map(
        (name, index) =>
          `幻灯片 ${index + 1}\n${texts(parse(name), "a:t").join("\n")}`,
      )
      .join("\n\n");
  return wordParagraphs(entries)
    .map((p) => texts(p, "w:t").join(""))
    .join("\n");
}
function textLocations(content, extension) {
  if (extension === '.xlsx') {
    const marks = [...content.matchAll(/(^工作表 [^\n]*)|(?:^| \| )([A-Z]+\d+): |(^\[读取说明[^\n]*)/gm)];
    let sheet = '';
    return marks.flatMap((mark, index) => {
      if (mark[1]) sheet = mark[1];
      if (!mark[2]) return [];
      return [{ offset: mark.index, end: marks[index + 1]?.index ?? content.length, label: `${sheet} · ${mark[2]}` }];
    });
  }
  let offset = 0,
    section = "",
    paragraph = 0,
    lineNumber = 0;
  return content.split("\n").flatMap((line) => {
    const start = offset;
    offset += line.length + 1;
    lineNumber++;
    if (!line.trim() || line.startsWith("[读取说明")) return [];
    if (/^(工作表 |幻灯片 )/.test(line)) section = line;
    const cells =
      extension === ".xlsx"
        ? [...line.matchAll(/(?:^| \| )([A-Z]+\d+): /g)]
        : [];
    if (cells.length)
      return cells.map((m, i) => ({
        offset: start + m.index,
        end: start + (cells[i + 1]?.index ?? line.length),
        label: `${section} · ${m[1]}`,
      }));
    return [
      {
        offset: start,
        end: start + line.length,
        label:
          extension === ".docx"
            ? `段落 ${++paragraph}`
            : section || `第 ${lineNumber} 行`,
        ...(section.startsWith("幻灯片 ")
          ? { page: Number(section.slice(4)) }
          : {}),
      },
    ];
  });
}
function fontText(bytes, name) {
  // Read the OpenType name table; never install or execute the font.
  if (bytes.length < 12) throw new Error("字体文件不完整。");
  const count = bytes.readUInt16BE(4);
  let table = -1;
  for (let i = 0; i < count && 12 + i * 16 + 16 <= bytes.length; i++) {
    const offset = 12 + i * 16;
    if (bytes.toString("ascii", offset, offset + 4) === "name")
      table = bytes.readUInt32BE(offset + 8);
  }
  if (table < 0 || table + 6 > bytes.length)
    return `字体文件：${name}（未找到名称表）`;
  const records = bytes.readUInt16BE(table + 2),
    start = table + bytes.readUInt16BE(table + 4),
    found = new Set();
  for (
    let i = 0;
    i < records && table + 6 + (i + 1) * 12 <= bytes.length;
    i++
  ) {
    const offset = table + 6 + i * 12,
      id = bytes.readUInt16BE(offset + 6),
      length = bytes.readUInt16BE(offset + 8),
      from = start + bytes.readUInt16BE(offset + 10);
    if (![1, 2, 4, 6].includes(id) || from + length > bytes.length) continue;
    const value = Buffer.from(bytes.subarray(from, from + length));
    const platform = bytes.readUInt16BE(offset);
    if ((platform === 0 || platform === 3) && value.length % 2 === 0)
      found.add(value.swap16().toString("utf16le"));
    else found.add(value.toString("latin1"));
  }
  return `字体文件：${name}\n字体名称/字重：${[...found].join("；")}\n仅提取字体元数据，不代表已安装字体或获得商用授权。`;
}
async function imagePreview(bytes, name, size = 2048) {
  const pipeline = sharp(bytes, {
    limitInputPixels: 80_000_000,
    pages: 1,
    failOn: "error",
  });
  const meta = await pipeline.metadata();
  const result = await pipeline
    .rotate()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88 })
    .toBuffer({ resolveWithObject: true });
  return {
    name,
    source: `data:image/jpeg;base64,${result.data.toString("base64")}`,
    width: result.info.width,
    height: result.info.height,
    originalWidth: meta.width,
    originalHeight: meta.height,
  };
}
async function parseMaterial(bytes, name, options = {}) {
  assertMaterialSize(name, bytes.length);
  const warnings = [],
    images = [];
  let content = "";
  if (IMAGE.test(name)) {
    if (options.lazyImages) {
      const meta = await sharp(bytes, {
        limitInputPixels: 80000000,
        pages: 1,
      }).metadata();
      images.push({ name, bytes, width: meta.width, height: meta.height });
    } else {
      const metadata = await sharp(bytes, { limitInputPixels: 80000000 }).metadata();
      if (/\.tiff?$/i.test(name) && metadata.pages > 1) {
        for (let page = 0; page < metadata.pages; page++) {
          const png = await sharp(bytes, { page, pages: 1, limitInputPixels: 80000000 }).png().toBuffer();
          images.push(await imagePreview(png, `${name} 第 ${page + 1} 页`));
        }
      } else images.push(await imagePreview(bytes, name));
    }
  } else if (TEXT.test(name)) {
    content =
      bytes[0] === 0xff && bytes[1] === 0xfe
        ? bytes.subarray(2).toString("utf16le")
        : bytes.toString("utf8");
  } else if (FONT.test(name)) content = fontText(bytes, name);
  else if (OFFICE.test(name)) {
    const archive = officeArchive(bytes), entries = archive.xml;
    content = officeText(entries, path.extname(name).toLowerCase());
    const locations = mediaLocations(entries);
    const media = archive.media;
    for (const entry of media) {
      // Archive validation errors must stop the read; only unsupported image
      // decoding is a warning. Inflate a single image instead of every media
      // part at once, and yield between images for the desktop event loop.
      const imageBytes = archive.read(entry);
      try {
        const label = `${name} / ${entry}${locations.has(entry) ? `（${[...new Set(locations.get(entry))].join("；")}）` : ""}`;
        images.push(
          options.lazyImages
            ? {
                name: label,
                bytes: imageBytes,
                location: [...new Set(locations.get(entry) || [])].join("；"),
              }
            : await imagePreview(imageBytes, label),
        );
      } catch {
        warnings.push(`${entry} 内嵌图片无法解码。`);
      }
      await new Promise(resolve => setImmediate(resolve));
    }
    content +=
      "\n[读取说明：已提取正文/单元格缓存值及可解码的内嵌图片；未渲染版式、图表、形状或重新计算公式。内嵌图片名称中的定位信息表示其锚点或页面；没有定位信息时不能推断其与某单元格/页面的对应关系。]";
    if (options.renderOffice && !options.lazyImages) {
      try { const preview = await officePreview(bytes, name, options); images.push(...preview.images); warnings.push(...preview.warnings); }
      catch (error) { warnings.push(`版式预览未完成：${error.message}`); }
    }
  } else if (extra.test(name)) {
    const parsed = await parseExtra(bytes, name, parseMaterial, options.depth || 0, options);
    content = parsed.content; images.push(...parsed.images); warnings.push(...parsed.warnings);
  } else throw new Error("暂不支持解析此格式。");
  if (/\.gif$/i.test(name)) warnings.push('GIF 按静态首帧预览读取，不表示动画全部帧已分析');
  if (options.readImages) {
    const recognize = options.recognizeImage || require('./glm-ocr.cjs').ocr;
    for (const image of images) {
      if (image.ocr) continue;
      image.ocr = await recognize(image.bytes || image.source);
      content += `\n[${image.name} · GLM OCR]\n${image.ocr.text || '未识别到文字，请结合原图查看。'}\n`;
    }
  }
  return {
    content,
    images,
    warnings,
    locations: options.fullText
      ? textLocations(content, path.extname(name).toLowerCase())
      : [],
  };
}
function createMaterialLibrary() {
  const sessions = new Map();
  async function scan(root) {
    root = await fs.realpath(root);
    const files = [],
      warnings = [];
    async function visit(directory) {
      for (const entry of await fs.readdir(directory, {
        withFileTypes: true,
      })) {
        if (
          entry.isSymbolicLink() ||
          entry.name.startsWith(".") ||
          entry.name.startsWith("~$")
        )
          continue;
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) await visit(target);
        else if (entry.isFile()) {
          const stat = await fs.stat(target);
          const relativePath = path.relative(root, target);
          files.push({
            id: crypto.randomUUID(),
            name: entry.name,
            relativePath,
            size: stat.size,
            supported: supported(entry.name) && !fileSizeIssue(entry.name, stat.size),
            reason:
              fileSizeIssue(entry.name, stat.size)
                ? fileSizeIssue(entry.name, stat.size)
                : supported(entry.name)
                  ? ""
                  : "暂不支持解析",
          });
        }
      }
    }
    await visit(root);
    const session = crypto.randomUUID();
    sessions.clear();
    sessions.set(session, {
      root,
      files,
      expires: Date.now() + 60 * 60 * 1000,
    });
    return { session, name: path.basename(root), files, warnings };
  }
  async function read(session, id) {
    const item = sessions.get(session),
      file = item?.files.find((file) => file.id === id);
    if (!item || item.expires < Date.now() || !file?.supported)
      throw new Error("文件选择已失效，请重新选择文件夹。");
    const target = await fs.realpath(path.join(item.root, file.relativePath));
    const relative = path.relative(item.root, target);
    if (relative.startsWith("..") || path.isAbsolute(relative))
      throw new Error("文件已移动到所选文件夹之外。");
    const handle = await fs.open(target, "r");
    let bytes;
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Error("文件已经改变。");
      assertMaterialSize(file.name, stat.size);
      bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const result = await handle.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!result.bytesRead) break;
        offset += result.bytesRead;
      }
      bytes = bytes.subarray(0, offset);
    } finally {
      await handle.close();
    }
    return {
      ...(await parseMaterial(bytes, file.name)),
      original: bytes.toString("base64"),
    };
  }
  return { scan, read };
}
module.exports = {
  OFFICE_TEXT_VERSION,
  supported,
  createMaterialLibrary,
  parseMaterial,
  textLocations,
  officeText,
  imagePreview,
};
