const crypto = require('node:crypto');
const { fileSizeLimit } = require('./material-limits.cjs');
async function readUpload(input, parse = require('./local-materials.cjs').parseMaterial) {
  if (!input || typeof input.name !== 'string' || /[\\/\x00]/.test(input.name)) throw new Error('无效的上传文件名');
  const limit = fileSizeLimit(input.name);
  if (typeof input.sourceData !== 'string' || input.sourceData.length > Math.ceil(limit / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.sourceData)) throw new Error('上传内容无效或超出大小限制');
  const bytes = Buffer.from(input.sourceData, 'base64');
  if (!bytes.length || bytes.length > limit) throw new Error('文件为空或超出大小限制');
  const version = crypto.createHash('sha256').update(bytes).digest('hex');
  const reading = { version, state: 'unsupported', warnings: [], locations: [], imageCount: 0 };
  if (!require('./local-materials.cjs').supported(input.name)) return { content: '', reading: { ...reading, warnings: ['此格式尚未解析；原件已保留。'] } };
  try {
    const result = await parse(bytes, input.name, { fullText: true, lazyImages: true, renderOffice: false });
    const imageCount = (result.images || []).length;
    return { content: result.content || '', reading: { ...reading, state: result.content?.trim() ? 'text-extracted' : 'needs-vision', imageCount, locations: result.locations || [], warnings: [...(result.warnings || []), ...(imageCount ? ['已提取图片资源，但尚未分析图片内容。'] : []), ...(!result.content?.trim() ? ['没有可用文字；不能据此认为已阅读文件内容。'] : [])] } };
  } catch (error) {
    return { content: '', reading: { ...reading, state: 'failed', warnings: [`解析失败：${error.message}。原件已保留，可重新导入或改用文字版。`] } };
  }
}
module.exports = { readUpload };
