#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

function usage() {
  throw new Error('Usage: node render_board.cjs <layout_manifest.json> <output.png> [node_modules_path] [browser_executable]');
}

const manifestPath = process.argv[2];
const outputPath = process.argv[3];
const modulesPath = process.argv[4];
const browserArgument = process.argv[5];
if (!manifestPath || !outputPath) usage();
const { chromium } = modulesPath ? require(path.join(path.resolve(modulesPath), 'playwright')) : require('playwright');
const browserCandidates = [
  browserArgument,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const browserExecutable = browserCandidates.find(candidate => fs.existsSync(candidate));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const baseDir = path.dirname(path.resolve(manifestPath));
const esc = value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const cssUrl = file => pathToFileURL(path.resolve(baseDir, file)).href;

const fonts = [];
for (const layer of manifest.layers) {
  if (layer.type === 'text' && layer.font_file) {
    const family = layer.font_family || `TwinStarsFont${fonts.length}`;
    if (!fonts.some(item => item.file === layer.font_file && item.family === family)) fonts.push({file: layer.font_file, family, weight: layer.font_weight || 400});
  }
}

const fontCss = fonts.map(item => `@font-face{font-family:"${esc(item.family)}";src:url("${cssUrl(item.file)}");font-weight:${item.weight};font-style:normal;font-display:block;}`).join('\n');
function style(layer) {
  return `position:absolute;left:${layer.x}px;top:${layer.y}px;width:${layer.width}px;height:${layer.height}px;z-index:${layer.z};`;
}
function renderLayer(layer) {
  if (layer.type === 'image') {
    return `<img src="${cssUrl(layer.src)}" style="${style(layer)}object-fit:${layer.fit || 'cover'};object-position:${esc(layer.position || '50% 50%')};"/>`;
  }
  if (layer.type === 'shape') {
    return `<div style="${style(layer)}background:${esc(layer.fill || 'transparent')};border:${Number(layer.stroke_width || 0)}px solid ${esc(layer.stroke || 'transparent')};border-radius:${Number(layer.radius || 0)}px;opacity:${layer.opacity == null ? 1 : Number(layer.opacity)}"></div>`;
  }
  const family = layer.font_family || 'sans-serif';
  return `<div style="${style(layer)}font-family:'${esc(family)}';font-weight:${Number(layer.font_weight || 400)};font-size:${Number(layer.font_size || 32)}px;line-height:${Number(layer.line_height || 1.2)};letter-spacing:${Number(layer.letter_spacing || 0)}px;color:${esc(layer.color || '#000')};text-align:${esc(layer.align || 'left')};overflow:hidden;white-space:pre-wrap;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${Number(layer.max_lines || 99)};">${esc(layer.text)}</div>`;
}

const html = `<!doctype html><meta charset="utf-8"><style>${fontCss}*{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent}.canvas{position:relative;width:${manifest.canvas.width}px;height:${manifest.canvas.height}px;overflow:hidden;background:${esc(manifest.canvas.background || 'transparent')}</style><div class="canvas">${manifest.layers.map(renderLayer).join('')}</div>`;

(async () => {
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), {recursive: true});
  const browser = await chromium.launch({headless: true, ...(browserExecutable ? {executablePath: browserExecutable} : {})});
  try {
    const page = await browser.newPage({viewport: {width: manifest.canvas.width, height: manifest.canvas.height}, deviceScaleFactor: 1});
    await page.setContent(html, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    await page.locator('.canvas').screenshot({path: outputPath, type: 'png'});
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.stack || error); process.exit(1); });
