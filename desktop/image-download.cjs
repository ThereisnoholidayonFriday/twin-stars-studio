const dns = require('node:dns/promises');
const { isIP } = require('node:net');
const { Agent } = require('undici');
const { readLimitedBody, cancelBody } = require('../server/limitedBody.cjs');

const IMAGE_DOWNLOAD_LIMIT = 50 * 1024 * 1024;
const REDIRECT_LIMIT = 5;
const blocked = () => Object.assign(new Error('图片地址必须指向公开 HTTPS 资源；本机模型仅允许已配置接口的同源图片'), {
  code: 'IMAGE_DESTINATION_BLOCKED', status: 502, category: 'response',
});
const hostname = url => url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
const loopback = host => host === 'localhost' || host === '::1' || (isIP(host) === 4 && /^127\./.test(host));

function publicImageAddress(address) {
  let value = String(address).toLowerCase().replace(/^\[|\]$/g, '');
  if (isIP(value) === 6) value = new URL(`http://[${value}]`).hostname.slice(1, -1);
  if (isIP(value) === 4) {
    const [a, b, c] = value.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  // No mapped IPv4, link-local, unique-local, multicast, documentation or transition ranges.
  return isIP(value) === 6 && /^[23][0-9a-f]{3}:/.test(value) &&
    !/^2001:(?:0:|:|2:|db8:|10:|20:)/.test(value) && !/^2002:|^3fff:/.test(value);
}

function parseImageTarget(value, trustedOrigin) {
  let url;
  try { url = new URL(value); } catch { throw blocked(); }
  const host = hostname(url);
  if (url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol)) throw blocked();
  const local = trustedOrigin === url.origin && loopback(host);
  if (!local && (url.protocol !== 'https:' || (isIP(host) ? !publicImageAddress(host) :
    !host.includes('.') || /\.(?:localhost|local|internal|lan)$/.test(host)))) throw blocked();
  return { url, host, local };
}

function trustedLocalOrigin(value, configuredBaseUrls) {
  let source;
  try { source = new URL(value); } catch { return undefined; }
  // This list comes from persisted user model configuration, never model output or redirect headers.
  return configuredBaseUrls.some(base => {
    try {
      const configured = new URL(base);
      return ['http:', 'https:'].includes(configured.protocol) && !configured.username && !configured.password &&
        loopback(hostname(configured)) && configured.origin === source.origin;
    } catch { return false; }
  }) ? source.origin : undefined;
}

async function resolveTarget(target, lookup, signal) {
  signal.throwIfAborted();
  const records = isIP(target.host)
    ? [{ address: target.host, family: isIP(target.host) }]
    : await new Promise((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve().then(() => lookup(target.host, { all: true, verbatim: true })).then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', onAbort));
    });
  signal.throwIfAborted();
  if (!Array.isArray(records) || !records.length || records.some(item =>
    !isIP(item.address) || (target.local ? !loopback(item.address) : !publicImageAddress(item.address)))) throw blocked();
  return records.map(item => ({ address: item.address, family: isIP(item.address) }));
}

async function readImageBytes(value, {
  signal: externalSignal,
  trustedLocalModelBaseUrls = [],
  fetcher = globalThis.fetch,
  lookup = dns.lookup,
  timeoutMs = 120000,
} = {}) {
  externalSignal?.throwIfAborted();
  if (typeof value !== 'string') throw blocked();
  if (/^data:/i.test(value)) {
    const separator = value.indexOf(',');
    if (!/^data:image\/(png|jpeg|webp|gif);base64$/i.test(value.slice(0, separator))) throw blocked();
    const encoded = value.slice(separator + 1);
    if (encoded.length > Math.ceil(IMAGE_DOWNLOAD_LIMIT / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw Object.assign(new Error('图片数据无效或超过 50 MB 限制'), { code: 'IMAGE_TOO_LARGE' });
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > IMAGE_DOWNLOAD_LIMIT) throw Object.assign(new Error('图片超过 50 MB 限制'), { code: 'IMAGE_TOO_LARGE' });
    return bytes;
  }
  const signal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(externalSignal ? [externalSignal] : [])]);
  const trustedOrigin = trustedLocalOrigin(value, trustedLocalModelBaseUrls);
  let current = value;
  const visited = new Set();
  for (let hop = 0; hop <= REDIRECT_LIMIT; hop++) {
    const target = parseImageTarget(current, trustedOrigin);
    // Once a local origin is explicitly chosen, redirects must stay on that same origin.
    if (trustedOrigin && target.url.origin !== trustedOrigin) throw blocked();
    if (visited.has(target.url.href)) throw Object.assign(new Error('图片地址重定向循环'), { code: 'IMAGE_REDIRECT_LOOP' });
    visited.add(target.url.href);
    const records = await resolveTarget(target, lookup, signal);
    // Pin the validated DNS result for this hop, preventing a second lookup from rebinding to an internal address.
    const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0, connect: {
      lookup: (host, options, callback) => {
        if (host.toLowerCase().replace(/\.$/, '') !== target.host) return callback(blocked());
        const candidates = options.family ? records.filter(item => item.family === options.family) : records;
        if (!candidates.length) return callback(blocked());
        callback(null, options.all ? candidates : candidates[0].address, candidates[0].family);
      },
    } });
    try {
      const response = await fetcher(target.url.href, {
        dispatcher, signal, redirect: 'manual', credentials: 'omit',
        headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif' },
      });
      // A custom transport that followed redirects behind our back is not a safe substitute.
      if (response.redirected || (response.url && new URL(response.url).href !== target.url.href)) {
        cancelBody(response.body); throw blocked();
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        cancelBody(response.body);
        const location = response.headers.get('location');
        if (!location || hop === REDIRECT_LIMIT) throw Object.assign(new Error('图片重定向次数超出限制或缺少目标地址'), { code: 'IMAGE_REDIRECT_LIMIT' });
        try { current = new URL(location, target.url).href; } catch { throw blocked(); }
        continue;
      }
      if (!response.ok) { cancelBody(response.body); throw Object.assign(new Error(`图片下载失败（HTTP ${response.status}）`), { code: 'IMAGE_DOWNLOAD_FAILED' }); }
      return await readLimitedBody(response, { maxBytes: IMAGE_DOWNLOAD_LIMIT, signal, label: '图片', code: 'IMAGE_TOO_LARGE' });
    } finally {
      // A canceled/oversized body must not keep the connection or worker alive.
      await dispatcher.destroy();
    }
  }
}

module.exports = { readImageBytes, publicImageAddress, IMAGE_DOWNLOAD_LIMIT };
