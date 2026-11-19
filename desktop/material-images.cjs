const fs = require('node:fs/promises');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { Readable } = require('node:stream');
const { hash, atomicBytes, within } = require('./service-storage.cjs');
const PREFIX = 'twin-stars://studio/material-images/';
const NAME = /^[a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif)$/;
const types = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };

// Immutable originals owned by the app. Never expose arbitrary folder paths or
// invalidate already imported assets when their source folder is unlinked.
function createMaterialImages(profile) {
  const root = path.join(profile, 'material-images');
  async function save(bytes, extension) {
    if (!types[extension]) throw new Error('不支持的资料图片格式');
    const name = hash(bytes) + '.' + extension, target = path.join(root, name);
    let valid = false;
    try { valid = hash(await fs.readFile(target)) === name.slice(0, 64); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    // Serialized, fsynced atomic commit precedes publishing the reference.
    if (!valid) await atomicBytes(target, bytes);
    return PREFIX + name;
  }
  async function response(request) {
    const name = request.url.startsWith(PREFIX) ? request.url.slice(PREFIX.length) : '';
    const origin = request.headers.get('origin');
    if (!NAME.test(name) || (origin && origin !== 'twin-stars://studio')) return new Response(null, { status: 403 });
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    try {
      const [parent, target] = await Promise.all([fs.realpath(root), fs.realpath(path.join(root, name))]);
      within(parent, path.relative(parent, target));
      const stat = await fs.stat(target);
      if (!stat.isFile()) return new Response(null, { status: 404 });
      const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(target));
      return new Response(body, { headers: {
        'Content-Type': types[name.split('.').at(-1)], 'Content-Length': String(stat.size),
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable',
      } });
    } catch { return new Response(null, { status: 404 }); }
  }
  async function persist(source) {
    // Legacy originals may exceed the new-import limit. Preserve bytes without
    // decoding pixels or returning another base64 copy to the renderer.
    if (typeof source !== 'string' || source.length > Math.ceil(128 * 1024 * 1024 * 4 / 3) + 200) throw new Error('单张旧图片超过 128 MB，已停止恢复；原资料仍保留。');
    const header = /^data:image\/[a-zA-Z0-9.+-]+;base64,/.exec(source.slice(0, 100));
    if (!header) throw new Error('只允许保存本地图片数据');
    const encoded = source.slice(header[0].length);
    if (!encoded.length || /[^A-Za-z0-9+/=\r\n]/.test(encoded)) throw new Error('图片编码无效，原资料仍保留。');
    const bytes = Buffer.from(encoded, 'base64');
    const extension = require('./image-files.cjs').imageExtension(bytes);
    return save(bytes, extension);
  }
  return { save, response, persist };
}
module.exports = { createMaterialImages, PREFIX };
