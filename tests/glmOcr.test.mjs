import { it, expect, vi, afterEach } from 'vitest';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const { ENDPOINT, CREDENTIAL_ID, CACHE_VERSION, createGlmOcr, configureOcr, credentialKey, parseResult } = createRequire(import.meta.url)('../desktop/glm-ocr.cjs');
import { createDocumentReader } from '../desktop/document-reader.cjs';
import { createFolderService } from '../desktop/folder-service.cjs';
import { localProbes } from '../desktop/capability-audit.cjs';
import { pdfFixture } from '../desktop/document-fixture.cjs';

const png = () => sharp({ create: { width: 24, height: 16, channels: 4, background: '#ffffff80' } }).png().toBuffer();
const reply = value => new Response(JSON.stringify(value));
afterEach(() => { configureOcr(createGlmOcr()); vi.unstubAllEnvs(); });

it('sends the GLM contract to the fixed official endpoint and returns text without invented confidence', async () => {
  const request = vi.fn(async (url, options) => {
    expect(url).toBe(ENDPOINT);
    expect(options.headers.Authorization).toBe('test-secret');
    expect(options.redirect).toBe('error');
    const body = JSON.parse(options.body);
    expect(body.model).toBe('glm-ocr');
    const meta = await sharp(Buffer.from(body.file.split(',')[1], 'base64')).metadata();
    expect(meta).toMatchObject({ width: 24, height: 16, format: 'png', hasAlpha: false });
    return reply({ md_results: ' 产品尺寸 42 cm\n', id: 'request-1', layout_details: [[{ content: '产品尺寸 42 cm', bbox_2d: [0, 0, 24, 16] }]] });
  });
  const result = await createGlmOcr({ getKey: () => 'test-secret', fetch: request })(await png());
  expect(result).toMatchObject({ text: '产品尺寸 42 cm', engine: 'glm-ocr', cacheVersion: CACHE_VERSION, requestId: 'request-1' });
  expect(result.confidence).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain('test-secret');
});

it('converts WebP and accepts PDF bytes and HTTPS source URLs', async () => {
  const request = vi.fn(async () => reply({ text: 'read' }));
  const recognize = createGlmOcr({ getKey: () => 'test-key', fetch: request });
  await recognize(await sharp(await png()).webp().toBuffer());
  expect(JSON.parse(request.mock.calls[0][1].body).file).toMatch(/^data:image\/png;base64,/);
  await recognize(pdfFixture());
  expect(JSON.parse(request.mock.calls[1][1].body).file).toMatch(/^data:application\/pdf;base64,/);
  await recognize('https://cdn.bigmodel.cn/static/logo/introduction.png');
  expect(JSON.parse(request.mock.calls[2][1].body).file).toBe('https://cdn.bigmodel.cn/static/logo/introduction.png');
});

it('supports layout-only and blank-page responses but rejects missing result fields', () => {
  expect(parseResult({ layout_details: [[{ content: '第一行' }, { content: '第二行' }]] }).text).toBe('第一行\n第二行');
  expect(parseResult({ md_results: '' }).text).toBe('');
  expect(() => parseResult({ id: 'not-a-result' })).toThrow('缺少');
});

it('requires the credential to match the OCR endpoint and does not perform paid diagnostic requests', async () => {
  vi.stubEnv('GLM_OCR_API_KEY', ''); vi.stubEnv('ZHIPU_API_KEY', '');
  const credentials = { list: async () => [{ id: CREDENTIAL_ID, baseUrl: ENDPOINT, key: 'configured-key' }] };
  expect(await credentialKey(credentials)).toBe('configured-key');
  expect(await credentialKey({ list: async () => [{ id: CREDENTIAL_ID, baseUrl: 'https://other.invalid', key: 'wrong' }] })).toBe('');
  expect(await localProbes(null, credentials).ocr()).toMatchObject({ status: 'configured' });
  const request = vi.fn();
  await expect(createGlmOcr({ getKey: () => '', fetch: request })(await png())).rejects.toThrow('配置');
  expect(request).not.toHaveBeenCalled();
});

it.each([401, 429, 503])('handles HTTP %s once, redacts upstream secrets and leaves the queue usable', async status => {
  const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: '1301', message: 'leaked-test-key' } }), { status }))
    .mockResolvedValueOnce(reply({ md_results: 'next succeeds' }));
  const recognize = createGlmOcr({ getKey: () => 'test-key', fetch: request }), bytes = await png();
  await expect(recognize(bytes)).rejects.toThrow(`HTTP ${status}`);
  expect(await recognize(bytes)).toMatchObject({ text: 'next succeeds' });
  expect(request).toHaveBeenCalledTimes(2);
});

it('rejects malformed successful responses and does not echo error body contents', async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response('secret-not-json')).mockResolvedValueOnce(reply({ error: { message: 'secret-key' } }));
  const recognize = createGlmOcr({ getKey: () => 'test-key', fetch: request }), bytes = await png();
  await expect(recognize(bytes)).rejects.toThrow('返回内容无效');
  await expect(recognize(bytes)).rejects.toThrow(/^GLM OCR 请求未完成/);
});

it('aborts a stalled request on timeout and an in-flight read on permission revocation', async () => {
  const request = vi.fn((_, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })));
  const bytes = await png();
  await expect(createGlmOcr({ getKey: () => 'test-key', fetch: request, timeoutMs: 30 })(bytes)).rejects.toThrow('超时');
  let revoked = false, started;
  const submitted = new Promise(resolve => { started = resolve; });
  const recognize = createGlmOcr({ getKey: () => 'test-key', fetch: (...args) => { started(); return request(...args); } });
  const reading = recognize(bytes, { check: async () => { if (revoked) throw new Error('revoked'); } });
  const rejected = expect(reading).rejects.toThrow('revoked');
  await submitted; revoked = true; await rejected;
  expect(request.mock.calls.at(-1)[1].signal.aborted).toBe(true);
});

it('replaces legacy OCR cache and persists only a successful GLM response', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-glm-cache-'));
  const reader = createDocumentReader(profile);
  try {
    const filename = path.join(profile, 'folder-documents', 'test', crypto.createHash('sha256').update('image').digest('hex') + '.json');
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, JSON.stringify({ text: 'legacy', ocr: true, confidence: 90 }));
    const request = vi.fn(async () => reply({ md_results: 'GLM result' }));
    configureOcr(createGlmOcr({ getKey: () => 'test-key', fetch: request }));
    const options = { id: 'test', key: 'image', check: async () => {} }, bytes = await png();
    expect(await reader.image(bytes, options)).toMatchObject({ text: 'GLM result', ocr: true });
    expect(await reader.image(bytes, options)).toMatchObject({ cached: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await fs.readFile(filename, 'utf8')).cacheVersion).toBe(CACHE_VERSION);
  } finally { await reader.close(); await fs.rm(profile, { recursive: true, force: true }); }
});

it('routes folder worker OCR through the main process and cancels revoked access', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-glm-worker-'));
  const folders = createFolderService(profile);
  try {
    const input = path.join(profile, 'input'); await fs.mkdir(input);
    await fs.writeFile(path.join(input, 'scan.pdf'), pdfFixture({ scan: true }));
    let started;
    const submitted = new Promise(resolve => { started = resolve; });
    const request = vi.fn((_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }); started();
    }));
    configureOcr(createGlmOcr({ getKey: () => 'main-process-key', fetch: request }));
    const folder = await folders.grant(input, 'p');
    const reading = folders.tool(folder.id, { tool: 'read_file', path: 'scan.pdf', page: 2 }, 'p');
    const rejected = expect(reading).rejects.toThrow();
    await submitted;
    await folders.manage(folder.id, { action: 'revoke', scope: 'p' });
    await rejected;
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    await expect(fs.access(path.join(profile, 'folder-documents', folder.id))).rejects.toThrow();
  } finally { await folders.close(); await fs.rm(profile, { recursive: true, force: true }); }
}, 30000);
