const { fileSizeLimit } = require('./material-limits.cjs');

// Only bytes explicitly uploaded in the brand editor are accepted. This route
// does not read arbitrary paths or grant filesystem access to the renderer.
async function readBrandDocument(
  input,
  parse = require("./local-materials.cjs").parseMaterial,
  recognizeImage,
) {
  if (
    !input ||
    typeof input.name !== "string" ||
    !/\.(pdf|pptx?|txt|md)$/i.test(input.name)
  )
    throw new Error("品牌手册支持 PDF、PPT、PPTX、TXT 和 Markdown 文件。");
  const maxBytes = fileSizeLimit(input.name), limitMB = maxBytes / 1024 / 1024;
  if (
    typeof input.sourceData !== "string" ||
    input.sourceData.length > Math.ceil(maxBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input.sourceData)
  )
    throw new Error(`品牌文档内容无效或超过 ${limitMB} MB。`);
  const bytes = Buffer.from(input.sourceData, "base64");
  if (!bytes.length || bytes.length > maxBytes)
    throw new Error(`品牌文档为空或超过 ${limitMB} MB。`);
  const result = await parse(bytes, input.name, { renderOffice: true, fullText: true, ocrEnabled: false, readImages: true, recognizeImage });
  return {
    content: result.content || "",
    images: (result.images || []).map(({ name, source }) => ({ name, source })),
    warnings: result.warnings || [],
    locations: result.locations || [],
  };
}

module.exports = { readBrandDocument };
