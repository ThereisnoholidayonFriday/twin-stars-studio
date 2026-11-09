const { inflateRawSync, crc32 } = require('node:zlib');
const { assertMaterialSize } = require('./material-limits.cjs');
const MiB = 1024 * 1024;
const LIMITS = Object.freeze({
  entries: 10000, images: 2000, xml: 16 * MiB, xmlTotal: 64 * MiB,
  media: 64 * MiB, expanded: 384 * MiB,
});
const mediaName = /\/media\/[^/]+\.(?:png|jpe?g|webp|tiff?|bmp|gif)$/i;

// Index the central directory without inflating images. Read one media item at
// a time, bound actual decompression output, and check its size and CRC before
// handing any bytes to an XML parser or image decoder.
function officeArchive(input, limits = LIMITS) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  assertMaterialSize('archive.xlsx', bytes.length);
  const invalid = () => { throw new Error('Office 压缩内容损坏或格式不支持。'); };
  const within = (offset, length, end = bytes.length) => {
    if (!Number.isSafeInteger(offset) || offset < 0 || length < 0 || offset + length > end) invalid();
  };
  let end = bytes.length - 22;
  for (; end >= Math.max(0, bytes.length - 65557); end--) {
    if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
  }
  if (end < Math.max(0, bytes.length - 65557)) invalid();
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) invalid();
  const count = bytes.readUInt16LE(end + 10);
  if (count !== bytes.readUInt16LE(end + 8) || count === 0xffff) invalid();
  if (count > limits.entries) throw new Error(`Office 压缩条目超过 ${limits.entries} 项限制。`);
  let cursor = bytes.readUInt32LE(end + 16);
  const directoryEnd = cursor + bytes.readUInt32LE(end + 12);
  within(cursor, directoryEnd - cursor, end);
  const entries = new Map(), names = new Set();
  let expanded = 0, xmlTotal = 0, imageCount = 0;
  for (let i = 0; i < count; i++) {
    within(cursor, 46, directoryEnd);
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) invalid();
    const flags = bytes.readUInt16LE(cursor + 8), method = bytes.readUInt16LE(cursor + 10);
    const compressed = bytes.readUInt32LE(cursor + 20), size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28), extraLength = bytes.readUInt16LE(cursor + 30), commentLength = bytes.readUInt16LE(cursor + 32);
    const offset = bytes.readUInt32LE(cursor + 42), crc = bytes.readUInt32LE(cursor + 16);
    within(cursor + 46, nameLength + extraLength + commentLength, directoryEnd);
    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (!name || name.includes('\\') || name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..') || /[\x00-\x1f]/.test(name))
      throw new Error('Office 压缩包包含越界路径。');
    if (names.has(name)) throw new Error('Office 压缩包包含重复条目。');
    names.add(name);
    if (/^(xl|ppt|word)\//.test(name) && (/\.(xml|rels)$/i.test(name) || mediaName.test(name))) {
      if ((flags & 1) || ![0, 8].includes(method) || size === 0xffffffff || compressed === 0xffffffff || offset === 0xffffffff || (method === 0 && compressed !== size)) invalid();
      const media = mediaName.test(name), limit = media ? limits.media : limits.xml;
      expanded += size;
      if (!media) xmlTotal += size;
      else imageCount++;
      if (size > limit || xmlTotal > limits.xmlTotal || expanded > limits.expanded || imageCount > limits.images)
        throw new Error(`Office 解压内容超过资源限制：${name}（单项正文 ${limits.xml / MiB} MB、单图 ${limits.media / MiB} MB、合计 ${limits.expanded / MiB} MB）。`);
      // Local data must precede the central directory. Never resolve archive
      // paths on disk or follow any relationship outside the extracted map.
      within(offset, 30, bytes.readUInt32LE(end + 16));
      if (bytes.readUInt32LE(offset) !== 0x04034b50 || bytes.readUInt16LE(offset + 8) !== method || (bytes.readUInt16LE(offset + 6) & 1)) invalid();
      const localNameLength = bytes.readUInt16LE(offset + 26), localExtraLength = bytes.readUInt16LE(offset + 28);
      const start = offset + 30 + localNameLength + localExtraLength;
      within(offset + 30, localNameLength + localExtraLength, bytes.readUInt32LE(end + 16));
      if (bytes.toString('utf8', offset + 30, offset + 30 + localNameLength) !== name) invalid();
      within(start, compressed, bytes.readUInt32LE(end + 16));
      entries.set(name, { start, compressed, size, method, crc, media });
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== directoryEnd) invalid();
  function read(name) {
    const entry = entries.get(name);
    if (!entry) return undefined;
    const compressed = bytes.subarray(entry.start, entry.start + entry.compressed);
    let value;
    try {
      value = entry.method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: Math.max(1, entry.size) });
    } catch { throw new Error(`Office 条目解压失败或实际大小超过限制：${name}`); }
    if (value.length !== entry.size || crc32(value) !== entry.crc)
      throw new Error(`Office 条目校验失败：${name}`);
    return value;
  }
  return {
    xml: Object.fromEntries([...entries].filter(([, e]) => !e.media).map(([name]) => [name, read(name)])),
    media: [...entries].filter(([, e]) => e.media).map(([name]) => name),
    read,
  };
}
module.exports = { officeArchive, OFFICE_ARCHIVE_LIMITS: LIMITS };
