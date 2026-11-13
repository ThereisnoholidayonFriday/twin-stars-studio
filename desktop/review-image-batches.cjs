const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const sharp = require('sharp');
const { hash, within } = require('./service-storage.cjs');

const REVIEW_IMAGE_PROTOCOL = 'visual-set-v2';
const xml = value => String(value).replace(/[<>&"']/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]);

async function readImage(root, asset, maximum, check, signal) {
  const file = within(root, asset.image.path), realRoot = await fs.realpath(root), realFile = await fs.realpath(file);
  within(realRoot, realFile);
  if ((await fs.stat(realFile)).size > maximum) throw Object.assign(new Error('终检图片超过读取上限：' + asset.asset_id), { code: 'REVIEW_IMAGE_TOO_LARGE', category: 'validation' });
  const parts = []; let size = 0;
  for await (const chunk of createReadStream(realFile, { signal })) {
    await check(); size += chunk.length;
    if (size > maximum) throw Object.assign(new Error('终检图片读取期间超过上限：' + asset.asset_id), { code: 'REVIEW_IMAGE_TOO_LARGE', category: 'validation' });
    parts.push(chunk);
  }
  return Buffer.concat(parts, size);
}

// Labels live outside the thumbnail pixels. Contact sheets are only evidence
// for overall product/style/sequence comparison, never a substitute for the
// original per-image review (especially exact copy, dimensions or fine detail).
async function thumbnail(bytes, asset) {
  const image = await sharp(bytes, { limitInputPixels: 100_000_000 }).rotate().resize(240, 180, { fit: 'contain', background: '#ffffff' }).png().toBuffer();
  const label = Buffer.from(`<svg width="240" height="32"><rect width="240" height="32" fill="white"/><text x="8" y="20" font-size="12" font-family="sans-serif" fill="black">${xml((asset.direction_id || '') + ' / ' + asset.asset_id)}</text></svg>`);
  return sharp({ create: { width: 240, height: 212, channels: 3, background: '#ffffff' } }).composite([{ input: image, left: 0, top: 0 }, { input: label, left: 0, top: 180 }]).png().toBuffer();
}

/**
 * Reviewer callbacks receive temporary data-URL arrays; they must not retain
 * them beyond the awaited callback. Only responses and pixel bindings should
 * enter reviewSession checkpoints. observe() provides durable call reuse.
 */
async function inspectReviewImageBatches({ root, assets, observe = (_key, work) => work(), inspectBatch, inspectOverview,
  check = () => {}, signal, onMetrics = () => {}, loadImage, batchSize = 4, maxImageBytes = 50 * 1024 * 1024,
  contactPageSize = 36, maxOverviewImages = 4, overviewProtocol = '' }) {
  if (!Array.isArray(assets) || !assets.length || new Set(assets.map(asset => asset.asset_id)).size !== assets.length) throw new Error('终检范围为空或包含重复图片');
  if (assets.some(asset => !asset.asset_id || !asset.image?.path || !/^[a-f0-9]{64}$/.test(asset.image.sha256))) throw new Error('终检图片缺少当前版本或指纹');
  batchSize = Math.max(1, Math.min(4, Number(batchSize) || 4));
  contactPageSize = Math.max(1, Math.min(36, Number(contactPageSize) || 36));
  maxOverviewImages = Math.max(1, Math.min(8, Number(maxOverviewImages) || 4));
  if (assets.length > contactPageSize * maxOverviewImages) throw Object.assign(new Error(`本轮套图有 ${assets.length} 张，超过当前有图联系表复核范围 ${contactPageSize * maxOverviewImages} 张；请明确拆分复核范围或提高已验证的复核容量，未省略图片`), { code: 'REVIEW_VISUAL_SCOPE_LIMIT', category: 'validation' });
  const verify = async () => { signal?.throwIfAborted(); await check(); };
  const imageBindings = assets.map(asset => ({ asset_id: asset.asset_id, direction_id: asset.direction_id, attempt_id: asset.attempt_id, sha256: asset.image.sha256 }));
  const identity = hash([REVIEW_IMAGE_PROTOCOL, imageBindings]);
  const observations = [], thumbnails = [], contactImages = [], contactSheets = [];
  let peakOriginalImages = 0, peakOriginalBytes = 0, peakThumbnailBytes = 0;
  const metrics = (extra = {}) => onMetrics({ peakOriginalImages, peakOriginalBytes, peakThumbnailBytes, ...extra });
  try {
    for (let offset = 0; offset < assets.length; offset += batchSize) {
      await verify();
      const batch = assets.slice(offset, offset + batchSize), images = [];
      let encodedBytes = 0;
      try {
        for (const asset of batch) {
          await verify();
          let bytes = await (loadImage ? loadImage(asset) : readImage(root, asset, maxImageBytes, verify, signal));
          if (!Buffer.isBuffer(bytes) || bytes.length > maxImageBytes) throw Object.assign(new Error('终检图片超过读取上限：' + asset.asset_id), { code: 'REVIEW_IMAGE_TOO_LARGE', category: 'validation' });
          if (hash(bytes) !== asset.image.sha256) throw new Error('终检图片版本已改变：' + asset.asset_id);
          const { format } = await sharp(bytes, { limitInputPixels: 100_000_000 }).metadata();
          if (!['png', 'jpeg', 'webp'].includes(format)) throw new Error('终检图片格式不支持：' + asset.asset_id);
          const image = `data:image/${format};base64,${bytes.toString('base64')}`;
          images.push(image); encodedBytes += Buffer.byteLength(image);
          thumbnails.push(await thumbnail(bytes, asset));
          bytes = null;
          peakOriginalImages = Math.max(peakOriginalImages, images.length);
          peakOriginalBytes = Math.max(peakOriginalBytes, encodedBytes);
          peakThumbnailBytes = Math.max(peakThumbnailBytes, thumbnails.reduce((sum, item) => sum + item.length, 0));
          metrics({ phase: 'load', originalImages: images.length, originalBytes: encodedBytes });
        }
        await verify();
        const result = await observe(`${REVIEW_IMAGE_PROTOCOL}:${identity}:batch:${offset}`, () => inspectBatch(images, batch, offset));
        observations.push(result);
      } finally {
        images.fill(null); images.length = 0;
        metrics({ phase: 'released', originalImages: 0, originalBytes: 0 });
      }
    }
    for (let offset = 0; offset < thumbnails.length; offset += contactPageSize) {
      await verify();
      const page = thumbnails.slice(offset, offset + contactPageSize), columns = Math.min(6, page.length), rows = Math.ceil(page.length / columns);
      let sheet = await sharp({ create: { width: columns * 240, height: rows * 212, channels: 3, background: '#e7e7e7' } })
        .composite(page.map((input, index) => ({ input, left: index % columns * 240, top: Math.floor(index / columns) * 212 }))).png().toBuffer();
      contactImages.push('data:image/png;base64,' + sheet.toString('base64'));
      contactSheets.push({ index: contactSheets.length + 1, sha256: hash(sheet), width: columns * 240, height: rows * 212, asset_ids: assets.slice(offset, offset + page.length).map(asset => asset.asset_id) });
      sheet = null;
    }
    thumbnails.fill(null); thumbnails.length = 0;
    await verify();
    const evidence = { protocol: REVIEW_IMAGE_PROTOCOL, observations, imageBindings, contactSheets,
      limitations: '联系表使用缩略图，仅用于跨批次、跨方向的产品、风格、构图、顺序及范围比对；准确文字、物理结构、尺寸和使用尺寸可读性仍以原图逐图审核为准。' };
    const result = await observe(`${REVIEW_IMAGE_PROTOCOL}:${identity}:overview${overviewProtocol ? ':' + overviewProtocol : ''}`, () => inspectOverview(contactImages, evidence));
    await verify();
    return { result, evidence, metrics: { peakOriginalImages, peakOriginalBytes, peakThumbnailBytes, contactSheets: contactSheets.length } };
  } finally {
    thumbnails.fill(null); thumbnails.length = 0; contactImages.fill(null); contactImages.length = 0;
    metrics({ phase: 'complete', originalImages: 0, originalBytes: 0, thumbnailImages: 0 });
  }
}
module.exports = { inspectReviewImageBatches, REVIEW_IMAGE_PROTOCOL };
