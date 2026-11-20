const { fileSizeLimit } = require('./material-limits.cjs');

// Explicitly uploaded bytes only. This endpoint never resolves renderer-provided filesystem paths.
async function readUploadedMaterial(input, parse = require('./local-materials.cjs').parseMaterial, recognizeImage) {
  if (!input || typeof input.name !== 'string' || !/\.(txt|md|csv|json|ya?ml|docx|xlsx|pptx|pdf|xmind)$/i.test(input.name)) throw new Error('暂不支持读取此文档格式。');
  const limit = fileSizeLimit(input.name);
  if (typeof input.sourceData !== 'string' || input.sourceData.length > Math.ceil(limit / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.sourceData)) throw new Error('上传文档内容无效或超过读取上限。');
  const bytes = Buffer.from(input.sourceData, 'base64');
  if (!bytes.length || bytes.length > limit) throw new Error('上传文档为空或超过读取上限。');
  const result = await parse(bytes, input.name, { fullText: true, renderOffice: false, ocrEnabled: false, readImages: true, recognizeImage });
  return { content: result.content || '', images: result.images || [], locations: result.locations || [], warnings: result.warnings || [] };
}
module.exports = { readUploadedMaterial };
