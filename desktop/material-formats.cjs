const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { unzipSync, strFromU8 } = require('fflate');
const { XMLParser } = require('fast-xml-parser');
const sharp = require('sharp');
const resources = require('./resource-path.cjs');
const run = promisify(execFile);
const extra = /\.(pdf|ai|psd|svg|xmind|zip|doc|xls|ppt|rtf|odt|ods|odp|html?|xml|tsx?|jsx?|py|css|sql|ini|log)$/i;
const MAX_EXPANDED = 256 * 1024 * 1024;

function archive(bytes) {
  let expanded = 0;
  return unzipSync(bytes, { filter(entry) {
    const name = entry.name.replaceAll('\\', '/');
    if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) throw new Error('压缩包包含越界路径');
    expanded += entry.originalSize;
    if (expanded > MAX_EXPANDED || entry.originalSize > 50 * 1024 * 1024) throw new Error('压缩包展开超过资源限制（单项 50 MB／合计 256 MB）');
    return !name.endsWith('/');
  } });
}
let ocrQueue = Promise.resolve();
async function ocr(source) {
  const work = ocrQueue.then(async () => {
    const { createWorker } = require('tesseract.js');
    const worker = await createWorker(['eng', 'chi_sim'], 1, {
      langPath: path.join(resources(), 'ocr'), cacheMethod: 'none', gzip: true,
      workerPath: require.resolve('tesseract.js/src/worker-script/node/index.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
    });
    try { const { data } = await worker.recognize(source); return { text: data.text, confidence: data.confidence }; }
    finally { await worker.terminate(); }
  });
  ocrQueue = work.catch(() => {});
  return work;
}
async function pdf(bytes, name) {
  const canvas = require('@napi-rs/canvas');
  global.DOMMatrix ||= canvas.DOMMatrix;
  global.ImageData ||= canvas.ImageData;
  global.Path2D ||= canvas.Path2D;
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false, disableFontFace: true });
  const doc = await loading.promise;
  const content = [], images = [], warnings = [], units = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const text = (await page.getTextContent()).items.map(item => item.str || '').join(' ');
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 2400 / Math.max(original.width, original.height)) });
      const target = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: target.getContext('2d'), viewport, canvas: target }).promise;
      const png = target.toBuffer('image/png');
      let recognized = '';
      if (text.trim().length < 30) {
        try { const result = await ocr(png); recognized = result.text; if (result.confidence < 60) warnings.push(`第 ${pageNumber} 页 OCR 置信度较低`); }
        catch (error) { warnings.push(`第 ${pageNumber} 页 OCR 未完成：${error.message}`); }
      }
      const locator = `${name} 第 ${pageNumber} 页`;
      content.push(`[${locator}]\n${text}\n${recognized ? '[OCR]\n' + recognized : ''}`);
      images.push({ name: locator, source: `data:image/png;base64,${png.toString('base64')}`, width: target.width, height: target.height });
      units.push({ locator, kind: 'page', text: text || recognized, imageIndex: images.length - 1 });
      page.cleanup();
    }
  } finally { await loading.destroy(); }
  return { content: content.join('\n\n'), images, warnings, units };
}
async function officePreview(bytes, name) {
  const executable = path.join(resources(), 'runtime', 'libreoffice', 'program', 'soffice.exe');
  if (!await fs.stat(executable).catch(() => null)) throw new Error('Office 转换组件不可用');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-office-'));
  try {
    const source = path.join(dir, 'input' + path.extname(name));
    await fs.writeFile(source, bytes);
    const profile = path.join(dir, 'profile');
    await fs.mkdir(path.join(profile, 'user'), { recursive: true });
    // Calc LM_NEVER=1; Writer's separate configuration enum uses Never=2.
    await fs.writeFile(path.join(profile, 'user', 'registrymodifications.xcu'), '<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item><item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>1</value></prop></item><item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop><prop oor:name="Field" oor:op="fuse"><value>false</value></prop><prop oor:name="Chart" oor:op="fuse"><value>false</value></prop></item></oor:items>');
    await run(executable, [`-env:UserInstallation=${require('node:url').pathToFileURL(profile).href}`, '--headless', '--norestore', '--nodefault', '--convert-to', 'pdf', '--outdir', dir, source], { windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 });
    const result = await pdf(await fs.readFile(path.join(dir, 'input.pdf')), name);
    result.warnings.push('页面来自 LibreOffice 转换，字体、图表或版式可能与原软件不同；公式结果以原文件缓存值为依据。');
    return result;
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
async function parseExtra(bytes, name, parse, depth = 0) {
  if (/\.(pdf|ai)$/i.test(name)) {
    if (!bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('没有可读取的 PDF 兼容内容，请导出 PDF 预览');
    return pdf(bytes, name);
  }
  if (/\.(doc|xls|ppt|rtf|odt|ods|odp)$/i.test(name)) return officePreview(bytes, name);
  if (/\.svg$/i.test(name)) {
    const source = bytes.toString('utf8');
    if (/<!DOCTYPE|<!ENTITY|<script|<foreignObject|(?:href|url)\s*[=(]\s*["']?\s*(?:https?:|file:|\/\/)/i.test(source)) throw new Error('SVG 含外部资源或可执行内容，未渲染');
    const png = await sharp(bytes, { limitInputPixels: 80_000_000 }).resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    const meta = await sharp(png).metadata();
    return { content: source.replace(/<[^>]+>/g, ' '), images: [{ name, source: 'data:image/png;base64,' + png.toString('base64'), width: meta.width, height: meta.height }], warnings: ['SVG 按静态画面读取'] };
  }
  if (/\.psd$/i.test(name)) {
    const canvas = require('@napi-rs/canvas');
    const psd = require('ag-psd');
    psd.initializeCanvas(canvas.createCanvas);
    const result = psd.readPsd(bytes, { skipLayerImageData: true, skipThumbnail: true });
    if (!result.canvas) throw new Error('PSD 无可读取合成预览，颜色模式或格式可能不支持');
    return { content: 'PSD 合成预览', images: [{ name, source: result.canvas.toDataURL('image/png'), width: result.width, height: result.height }], warnings: ['仅合成预览，不表示完整图层或隐藏内容已读取'] };
  }
  if (/\.(zip|xmind)$/i.test(name)) {
    if (depth >= 3) throw new Error('压缩包嵌套超过 3 层');
    const entries = archive(bytes), contents = [], images = [], warnings = [];
    if (/\.xmind$/i.test(name)) {
      if (entries['content.json']) contents.push(JSON.stringify(JSON.parse(strFromU8(entries['content.json'])), null, 2));
      else if (entries['content.xml']) {
        const xml = strFromU8(entries['content.xml']);
        if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('XMind 包含不支持的 XML 实体');
        contents.push(JSON.stringify(new XMLParser({ ignoreAttributes: false }).parse(xml), null, 2));
      } else throw new Error('XMind 缺少可读取的主题内容');
    }
    for (const [entry, data] of Object.entries(entries)) {
      if (/\.xmind$/i.test(name) && !/\.(png|jpe?g|webp|gif)$/i.test(entry)) continue;
      try {
        const result = await parse(Buffer.from(data), entry, { depth: depth + 1 });
        contents.push(`[${name}!/${entry}]\n${result.content}`);
        images.push(...result.images.map(image => ({ ...image, name: `${name}!/${entry} / ${image.name}` })));
        warnings.push(...result.warnings.map(w => `${entry}：${w}`));
      } catch (error) { warnings.push(`${entry}：${error.message}`); }
    }
    return { content: contents.join('\n\n'), images, warnings };
  }
  const source = bytes.toString('utf8');
  return { content: /\.html?$/i.test(name) ? source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ') : source, images: [], warnings: [] };
}
module.exports = { extra, parseExtra, officePreview, ocr, archive };
