const { hash } = require('./service-storage.cjs');
const COVERAGE_VERSION = 'upload-visual-coverage-1';
async function buildVisualCoverage(bytes, name, parse = require('./local-materials.cjs').parseMaterial) {
  const original = /\.(png|jpe?g|webp|bmp)$/i.test(name), pdf = /\.pdf$/i.test(name), office = /\.(docx|xlsx|pptx)$/i.test(name);
  if (!original && !pdf && !office) return { unsupported: '当前支持单帧原图、PDF实际页面及DOCX/XLSX/PPTX提取的栅格嵌图；其他范围未覆盖。' };
  if (bytes.length > 32 * 1024 * 1024) return { unsupported: '视觉提取超过32MiB本机处理上限，未发送模型；请拆分原件。' };
  let totalPages;
  if (original) {
    const metadata = await require('sharp')(bytes, { limitInputPixels: 80000000 }).metadata();
    if ((metadata.pages || 1) > 1) return { unsupported: '检测到多帧图像，不能以首帧代表全部内容。' };
  }
  if (pdf) {
    const canvas = require('@napi-rs/canvas'); global.DOMMatrix ||= canvas.DOMMatrix; global.ImageData ||= canvas.ImageData; global.Path2D ||= canvas.Path2D;
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false, disableFontFace: true });
    try { totalPages = (await loading.promise).numPages; } finally { await loading.destroy(); }
    if (totalPages > 12) return { unsupported: `PDF共有${totalPages}页，超过本次12页提取上限；未把截断页面冒充全文。`, totalPages };
  }
  const parsed = await parse(bytes, name, { renderOffice: false, fullText: true });
  const allImages = parsed.images || [];
  if (pdf && allImages.length !== totalPages) throw new Error('PDF实际渲染页面数量与原件页数不一致，未建立可复用视觉覆盖。');
  const images = allImages.slice(0, 12);
  const scope = original ? 'original-image' : pdf ? 'pdf-pages' : 'embedded-images';
  const sourceVersion = hash(bytes);
  const pageNumbers = pdf ? images.map(image => Number(String(image.name || '').match(/ 第 (\d+) 页$/)?.[1])) : [];
  if (pdf && (pageNumbers.some(page => !Number.isInteger(page) || page < 1 || page > totalPages) || new Set(pageNumbers).size !== totalPages)) throw new Error('PDF页面定位缺失或重复，未用数组顺序猜测原页号。');
  const units = images.map((image, index) => {
    if (typeof image.source !== 'string' || !image.source.startsWith('data:image/')) throw new Error('缺少实际渲染图片');
    const kind = original ? 'original-image' : pdf ? 'page' : 'embedded-image';
    const imageHash = hash(image.source);
    return { id: hash([sourceVersion, COVERAGE_VERSION, kind, index, imageHash]), kind, locator: image.name || `${name} 提取图片${index + 1}`, ...(pdf ? { page: pageNumbers[index] } : {}), imageHash, status: 'pending' };
  });
  const manifestComplete = original ? units.length === 1 : pdf ? units.length === totalPages : false;
  const warnings = [...(parsed.warnings || []), ...(office ? ['仅覆盖提取出的栅格内嵌图片；未渲染文档整页，图表、形状及未提取图片不在覆盖内。'] : []), ...(allImages.length > 12 ? [`仅列出前12张提取图片，共提取${allImages.length}张；未列出部分不视为已读。`] : [])];
  return { scope, units, images, totalPages, totalExtracted: allImages.length, manifestComplete, warnings, coverageVersion: COVERAGE_VERSION, coverageHash: hash([sourceVersion, COVERAGE_VERSION, scope, totalPages || null, allImages.length, units.map(({ id, locator, page, imageHash }) => ({ id, locator, page, imageHash }))]) };
}
module.exports = { buildVisualCoverage, COVERAGE_VERSION };
