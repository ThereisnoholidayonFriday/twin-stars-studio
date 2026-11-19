const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { ocr, officePreview } = require('../desktop/material-formats.cjs');
(async () => {
  const png = await sharp(Buffer.from('<svg width="600" height="160"><rect width="600" height="160" fill="white"/><text x="30" y="100" font-size="60">READ 12345</text></svg>')).png().toBuffer();
  const recognized = await ocr(png); assert.match(recognized.text, /12345/);
  const document = await officePreview(Buffer.from('{\\rtf1\\ansi Local document FACT 87654}'), 'fixture.rtf');
  assert.equal(document.images.length, 1); assert.match(document.content, /87654/);
  const output = path.resolve('build-cache/material-runtime-smoke'); await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ ocr: recognized, office: { pages: document.images.length, text: document.content } }, null, 2));
  console.log('Live GLM OCR, Office conversion and PDF rendering verified.');
})().catch(e => { console.error(e); process.exitCode = 1; });
