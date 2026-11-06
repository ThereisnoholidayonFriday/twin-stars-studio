const MAX_BYTES = 50 * 1024 * 1024;

// Only bytes explicitly uploaded in the brand editor are accepted. This route
// does not read arbitrary paths or grant filesystem access to the renderer.
async function readBrandDocument(
  input,
  parse = require("./local-materials.cjs").parseMaterial,
) {
  if (
    !input ||
    typeof input.name !== "string" ||
    !/\.(pdf|pptx?|txt|md)$/i.test(input.name)
  )
    throw new Error("品牌手册支持 PDF、PPT、PPTX、TXT 和 Markdown 文件。");
  if (
    typeof input.sourceData !== "string" ||
    input.sourceData.length > Math.ceil(MAX_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input.sourceData)
  )
    throw new Error("品牌文档内容无效或超过 50 MB。");
  const bytes = Buffer.from(input.sourceData, "base64");
  if (!bytes.length || bytes.length > MAX_BYTES)
    throw new Error("品牌文档为空或超过 50 MB。");
  const result = await parse(bytes, input.name, { renderOffice: true });
  return {
    content: result.content || "",
    images: (result.images || []).map(({ name, source }) => ({ name, source })),
    warnings: result.warnings || [],
  };
}

module.exports = { readBrandDocument };
