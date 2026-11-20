const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { ocr: recognizeImage, CACHE_VERSION } = require("./glm-ocr.cjs");
let pdfModule;
async function withPdf(bytes, callback) {
  pdfModule ||= import("pdfjs-dist/legacy/build/pdf.mjs");
  const { getDocument } = await pdfModule;
  const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
    cMapUrl: path.join(root, "cmaps").replace(/\\/g, "/") + "/",
    cMapPacked: true,
    standardFontDataUrl:
      path.join(root, "standard_fonts").replace(/\\/g, "/") + "/",
    wasmUrl: path.join(root, "wasm").replace(/\\/g, "/") + "/",
    verbosity: 0,
  });
  try {
    return await callback(await task.promise);
  } catch (e) {
    if (e.name === "PasswordException")
      throw new Error("PDF 受密码保护，请先提供已解密的副本。");
    if (e.name === "InvalidPDFException")
      throw new Error("PDF 文件损坏或格式无效，无法读取。");
    throw e;
  } finally {
    await task.destroy();
  }
}
async function pageText(page) {
  const text = await page.getTextContent();
  return text.items
    .map((i) => (i.str ? i.str + (i.hasEOL ? "\n" : " ") : ""))
    .join("")
    .trim();
}
async function renderPage(doc, page) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, 2600 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const surface = doc.canvasFactory.create(
    Math.ceil(viewport.width),
    Math.ceil(viewport.height),
  );
  try {
    await page.render({ canvasContext: surface.context, viewport }).promise;
    return {
      bytes: surface.canvas.toBuffer("image/png"),
      width: surface.canvas.width,
      height: surface.canvas.height,
    };
  } finally {
    doc.canvasFactory.destroy(surface);
  }
}
function createDocumentReader(profile) {
  let queue = Promise.resolve(),
    stopped = false;
  // One expensive document/OCR task at a time; UI and grant management remain responsive.
  const serial = (fn) => {
    const next = queue
      .catch(() => {})
      .then(() => {
        if (stopped) throw new Error("资料后台已停止");
        return fn();
      });
    queue = next;
    return next;
  };
  const cacheFile = (id, key) =>
    path.join(
      profile,
      "folder-documents",
      id,
      crypto.createHash("sha256").update(key).digest("hex") + ".json",
    );
  async function cached(id, key) {
    try {
      const value = JSON.parse(await fs.readFile(cacheFile(id, key), "utf8"));
      return value.cacheVersion === CACHE_VERSION && typeof value.text === "string" ? value : null;
    } catch {
      return null;
    }
  }
  async function save(id, key, value, check) {
    await check();
    const file = cacheFile(id, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await check();
    await fs.writeFile(file, JSON.stringify(value));
    try {
      await check();
    } catch (e) {
      await fs.rm(file, { force: true });
      throw e;
    }
  }
  async function recognize(bytes, check) {
    const result = await recognizeImage(bytes, { check: async () => {
      if (stopped) throw new Error("资料后台已停止");
      await check();
    } });
    await check();
    return { ...result, ocr: true };
  }
  async function ocr(id, key, bytes, check) {
    const existing = await cached(id, key);
    if (existing) {
      await check();
      return { ...existing, cached: true };
    }
    const value = await recognize(bytes, check);
    await save(id, key, value, check);
    return value;
  }
  return {
    index(bytes, { id, key, check }) {
      return serial(() =>
        withPdf(bytes, async (doc) => {
          let content = "";
          const locations = [],
            warnings = [];
          let scanned = 0;
          const total = Math.min(doc.numPages, 500);
          for (let number = 1; number <= total; number++) {
            await check();
            const page = await doc.getPage(number);
            let text = await pageText(page),
              recognized = await cached(id, key + ":page:" + number);
            if (recognized) text = text && text !== recognized.text ? text + '\n[GLM OCR]\n' + recognized.text : recognized.text;
            if (!text.trim()) scanned++;
            const label = `PDF 第 ${number} 页${recognized ? " · OCR" : ""}`;
            const offset = content.length;
            content += `[${label}]\n${text}\n\n`;
            locations.push({
              offset,
              end: content.length,
              label,
              page: number,
              ocr: !!recognized,
            });
            page.cleanup();
          }
          if (scanned)
            warnings.push(
              `${scanned} 页未提取到文字，打开对应页后自动通过 GLM OCR 联网识别；识别后可搜索。`,
            );
          if (total < doc.numPages)
            warnings.push(
              `共 ${doc.numPages} 页，自动正文索引覆盖前 500 页；可按页读取其余页面。`,
            );
          return {
            content,
            locations,
            warnings,
            pageCount: doc.numPages,
            images: [],
          };
        }),
      );
    },
    page(
      bytes,
      {
        id,
        key,
        page: pageNumber = 1,
        preview = false,
        forceOcr = true,
        check,
      },
    ) {
      return serial(() =>
        withPdf(bytes, async (doc) => {
          if (
            !Number.isInteger(pageNumber) ||
            pageNumber < 1 ||
            pageNumber > doc.numPages
          )
            throw new Error(`页码应为 1–${doc.numPages}`);
          await check();
          const page = await doc.getPage(pageNumber);
          let text = await pageText(page);
          const previous = await cached(id, key + ":page:" + pageNumber);
          let result = previous ? { ...previous, cached: true } : { text };
          if (preview || (forceOcr && !previous)) {
            const rendered = await renderPage(doc, page);
            if (forceOcr && !previous)
              result = await ocr(id, key + ":page:" + pageNumber, rendered.bytes, check);
            if (preview)
              result = {
                ...result,
                image: `data:image/png;base64,${rendered.bytes.toString("base64")}`,
                width: rendered.width,
                height: rendered.height,
              };
          }
          await check();
          return {
            ...result,
            nativeText: text,
            page: pageNumber,
            pageCount: doc.numPages,
            location: `PDF 第 ${pageNumber} 页${result.ocr ? " · OCR" : ""}`,
            nextPage: pageNumber < doc.numPages ? pageNumber + 1 : null,
            warnings: result.ocr
              ? [
                  result.text
                    ? "OCR 可能存在错字，请结合原页核对关键数字和要求。"
                    : "未识别到文字，可查看原页；这不代表页面没有内容。",
                ]
              : [],
          };
        }),
      );
    },
    image(bytes, { id, key, check }) {
      return serial(() => ocr(id, key, bytes, check));
    },
    async revoke(id) {
      await queue.catch(() => {});
      await fs.rm(path.join(profile, "folder-documents", id), {
        recursive: true,
        force: true,
      });
    },
    async close() {
      stopped = true;
      await queue.catch(() => {});
    },
  };
}
module.exports = { createDocumentReader };
