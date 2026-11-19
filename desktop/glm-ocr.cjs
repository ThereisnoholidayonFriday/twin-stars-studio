const sharp = require('sharp');

const ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/layout_parsing';
const MODEL = 'glm-ocr';
const CREDENTIAL_ID = 'studio-glm-ocr';
const CACHE_VERSION = 'glm-ocr-v1';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

async function credentialKey(credentials) {
  const entry = credentials && (await credentials.list()).find(item => item.id === CREDENTIAL_ID && item.baseUrl === ENDPOINT);
  return entry?.key || process.env.GLM_OCR_API_KEY || process.env.ZHIPU_API_KEY || '';
}

async function prepareFile(source) {
  if (typeof source === 'string' && /^https:\/\//i.test(source)) {
    const url = new URL(source);
    if (url.username || url.password) throw new Error('OCR 图片地址不能包含凭据');
    return url.href;
  }
  if (typeof source === 'string' && /^data:[^;,]+;base64,/.test(source)) source = Buffer.from(source.slice(source.indexOf(',') + 1), 'base64');
  if (!(source instanceof Uint8Array) || !source.length) throw new Error('OCR 需要有效的图片或 PDF 内容');
  const bytes = Buffer.from(source);
  if (bytes.subarray(0, 5).toString() === '%PDF-') {
    if (bytes.length > 50 * 1024 * 1024) throw new Error('GLM OCR 的 PDF 文件不能超过 50 MB');
    return 'data:application/pdf;base64,' + bytes.toString('base64');
  }
  // Normalize formats such as WebP/TIFF and orientation before sending to GLM.
  const input = sharp(bytes, { limitInputPixels: 80_000_000, pages: 1 }).rotate().flatten({ background: '#fff' });
  let normalized = await input.clone().png().toBuffer(), mime = 'image/png';
  if (normalized.length > MAX_IMAGE_BYTES) { normalized = await input.clone().jpeg({ quality: 92 }).toBuffer(); mime = 'image/jpeg'; }
  if (normalized.length > MAX_IMAGE_BYTES) throw new Error('GLM OCR 的单张图片不能超过 10 MB，请缩小图片后重试');
  return `data:${mime};base64,${normalized.toString('base64')}`;
}

function parseResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('GLM OCR 返回了无效的识别结果');
  const layout = Array.isArray(value.layout_details) ? value.layout_details : undefined;
  const text = typeof value.md_results === 'string' ? value.md_results
    : typeof value.text === 'string' ? value.text
      : layout ? layout.flat().filter(item => typeof item?.content === 'string').map(item => item.content).join('\n') : null;
  if (text === null) throw new Error('GLM OCR 返回结果缺少文字和版面信息');
  // GLM does not provide Tesseract-style confidence scores; never invent one.
  return { text: text.trim(), engine: MODEL, cacheVersion: CACHE_VERSION,
    ...(layout ? { layout } : {}), ...(typeof value.id === 'string' ? { requestId: value.id } : {}) };
}

function serviceError(status, body) {
  const code = /^\d{3,8}$/.test(String(body?.error?.code)) ? String(body.error.code) : '';
  const detail = status === 401 || status === 403 ? '密钥无效或没有权限，请在设置中更新 GLM OCR 密钥'
    : status === 429 ? '请求过于频繁或额度不足，请稍后重试并检查账户额度'
      : status >= 500 ? '服务暂时不可用，请稍后重试'
        : '请求未完成，请检查文件格式、大小及账户额度';
  // Do not echo provider response bodies: they may contain credentials/input.
  return Object.assign(new Error(`GLM OCR ${detail}${status ? `（HTTP ${status}${code ? '，' + code : ''}）` : ''}`), { httpStatus: status, code: 'GLM_OCR_REQUEST_FAILED' });
}

function createGlmOcr({ getKey = () => credentialKey(), fetch: request = (...args) => fetch(...args), timeoutMs = 120000 } = {}) {
  let queue = Promise.resolve();
  async function recognize(source, { check = async () => {}, signal } = {}) {
    const task = queue.catch(() => {}).then(async () => {
      await check(); signal?.throwIfAborted();
      const key = String(await getKey() || '').trim();
      if (!key || /[\r\n\0]/.test(key)) throw new Error('请先在设置 → 模型服务中配置 GLM OCR 密钥');
      const controller = new AbortController();
      const abort = () => controller.abort(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      let checking = false;
      const timer = setTimeout(() => controller.abort(new Error('GLM OCR 请求超时，请稍后重试')), timeoutMs);
      const poll = setInterval(async () => {
        if (checking || controller.signal.aborted) return;
        checking = true;
        try { await check(); } catch (error) { controller.abort(error); } finally { checking = false; }
      }, 150);
      try {
        const file = await prepareFile(source);
        await check(); controller.signal.throwIfAborted();
        let response;
        try {
          response = await request(ENDPOINT, { method: 'POST', redirect: 'error', signal: controller.signal,
            headers: { Authorization: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, file }) });
        } catch {
          controller.signal.throwIfAborted();
          throw new Error('GLM OCR 连接失败，请检查网络后重试');
        }
        let body;
        try {
          const { readLimitedBody } = require('../server/limitedBody.cjs');
          body = JSON.parse((await readLimitedBody(response, { maxBytes: 16 * 1024 * 1024, signal: controller.signal, label: 'GLM OCR 响应' })).toString('utf8'));
        } catch {
          controller.signal.throwIfAborted();
          if (!response.ok) throw serviceError(response.status);
          throw new Error('GLM OCR 返回内容无效或过大，请稍后重试');
        }
        if (!response.ok || body?.error) throw serviceError(response.status, body);
        await check(); controller.signal.throwIfAborted();
        return parseResult(body);
      } finally { clearTimeout(timer); clearInterval(poll); signal?.removeEventListener('abort', abort); }
    });
    queue = task.catch(() => {});
    return task;
  }
  return recognize;
}

let implementation = createGlmOcr();
const ocr = (...args) => implementation(...args);
function configureOcr(recognize) { implementation = recognize; }
module.exports = { ENDPOINT, MODEL, CREDENTIAL_ID, CACHE_VERSION, credentialKey, prepareFile, parseResult, createGlmOcr, configureOcr, ocr };
