// Run with Electron. Read a process environment variable or stdin; never use key arguments.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const { createCredentialStore } = require('../desktop/model-credentials.cjs');
const glm = require('../desktop/glm-ocr.cjs');
app.disableHardwareAcceleration();
const profileArgument = process.argv.find(value => value.startsWith('--profile='));
const outputArgument = process.argv.find(value => value.startsWith('--output='));
if (!profileArgument) throw new Error('An explicit --profile= directory is required');
const profile = path.resolve(profileArgument.slice('--profile='.length));
// Async safeStorage uses the profile's OS encryption state as well as the Windows account.
require('node:fs').mkdirSync(profile, { recursive: true });
app.setName('Twin Stars Studio');
app.setPath('userData', profile);
const input = process.env.GLM_OCR_API_KEY ? Promise.resolve(process.env.GLM_OCR_API_KEY) : new Promise((resolve, reject) => {
  let value = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    value += chunk;
    if (value.length > 8192) reject(new Error('Invalid key length'));
    if (value.includes('\n')) { resolve(value.trim()); process.stdin.pause(); }
  });
  process.stdin.on('end', () => resolve(value.trim()));
  process.stdin.on('error', reject);
});
app.whenReady().then(async () => {
  const credentials = createCredentialStore(profile, safeStorage);
  const key = await input;
  await credentials.save({ id: glm.CREDENTIAL_ID, baseUrl: glm.ENDPOINT, key });
  assert.equal((await credentials.list()).find(entry => entry.id === glm.CREDENTIAL_ID)?.key, key);
  delete process.env.GLM_OCR_API_KEY;
  console.log('GLM OCR credential encrypted and saved.');
  if (process.argv.includes('--verify')) {
    glm.configureOcr(glm.createGlmOcr({ getKey: () => glm.credentialKey(credentials) }));
    const { createCanvas } = require('@napi-rs/canvas');
    const canvas = createCanvas(1200, 300), ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1200, 300); ctx.fillStyle = '#000';
    ctx.font = '48px "Microsoft YaHei", sans-serif';
    ctx.fillText('中文识别 产品尺寸 42 cm', 50, 100); ctx.fillText('GLM OCR TEST 12345', 50, 200);
    const image = await require('../desktop/material-formats.cjs').ocr(canvas.toBuffer('image/png'));
    assert.match(image.text, /12345/); assert.match(image.text, /产品尺寸/);
    const output = path.resolve(outputArgument ? outputArgument.slice('--output='.length) : 'build-cache/glm-ocr-live');
    const fixtureDirectory = path.join(output, 'fixtures');
    await fs.mkdir(fixtureDirectory, { recursive: true });
    await fs.writeFile(path.join(fixtureDirectory, 'scan.pdf'), require('../desktop/document-fixture.cjs').pdfFixture({ scan: true }));
    const folders = require('../desktop/folder-service.cjs').createFolderService(path.join(output, 'test-profile'));
    try {
      const folder = await folders.grant(fixtureDirectory, 'ocr-test');
      const page = await folders.tool(folder.id, { tool: 'read_file', path: 'scan.pdf', page: 2 }, 'ocr-test');
      assert.match(page.text, /42/); assert.match(page.text, /包装尺寸/);
      const cached = await folders.tool(folder.id, { tool: 'read_file', path: 'scan.pdf', page: 2 }, 'ocr-test');
      assert.equal(cached.cached, true);
      const report = { ok: true, engine: glm.MODEL, checkedAt: new Date().toISOString(), imageText: image.text, pdfText: page.text, pdfCacheReused: true, keyStoredEncrypted: true };
      await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report));
    } finally { await folders.close(); }
  }
  app.exit(0);
}).catch(error => { console.error(error.message); app.exit(1); });
