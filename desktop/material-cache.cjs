const { hash, read, pending, storageError } = require('./service-storage.cjs');

// Repair derived data only. Successful observations live in separate notes
// files and are deliberately never rewritten by these helpers.
async function readDerivedCache(file) {
  if (await pending(file)) throw storageError({ code: 'SAVE_PENDING' }, 'recovery', true);
  try { return { value: await read(file) }; }
  catch (error) {
    if (error instanceof SyntaxError) return { value: null, issue: '解析缓存 JSON 已损坏' };
    throw error;
  }
}
function cacheIssue(cache, file) {
  if (!cache) return '解析缓存缺失';
  if (!Array.isArray(cache.fragments) || !Array.isArray(cache.warnings)) return '解析缓存结构不完整';
  if (file.cacheSha256 && hash(cache) !== file.cacheSha256) return '解析缓存完整性校验失败';
  if (cache.fileSha256 && cache.fileSha256 !== file.sha256) return '解析缓存与原文件不一致';
  if (Number.isInteger(file.fragments) && cache.fragments.length !== file.fragments) return '解析缓存片段数量不一致';
  let characters = 0, images = 0;
  for (const fragment of cache.fragments) {
    if (!fragment || typeof fragment.locator !== 'string') return '解析缓存缺少来源定位';
    if (fragment.kind === 'text') {
      if (typeof fragment.text !== 'string') return '解析缓存正文不完整';
      characters += fragment.text.length;
    } else if (fragment.kind === 'image') {
      if (!fragment.image || typeof fragment.image.source !== 'string' || !fragment.image.source.startsWith('data:image/') || typeof fragment.image.name !== 'string' || fragment.imageIndex !== images++) return '解析缓存图片不完整';
    } else return '解析缓存片段类型无效';
  }
  if (Number.isInteger(file.characters) && characters !== file.characters) return '解析缓存正文长度不一致';
  if (Number.isInteger(file.images) && images !== file.images) return '解析缓存图片数量不一致';
  return '';
}
function buildMaterialCache(parsed, file) {
  if (typeof parsed.content !== 'string' || !Array.isArray(parsed.images) || !Array.isArray(parsed.warnings)) throw new Error('资料解析器没有返回完整正文、图片与读取说明');
  const fragments = [], locations = Array.isArray(parsed.locations) ? parsed.locations : [];
  // Parent boundaries, locators and ordinal IDs remain compatible with all
  // existing notes. Smaller model chunks are owned by material-text.cjs.
  for (let offset = 0; offset < parsed.content.length; offset += 12000) {
    const end = Math.min(offset + 12000, parsed.content.length);
    fragments.push({ kind: 'text', locator: `${file.relativePath} 字符 ${offset + 1}–${end}`, text: parsed.content.slice(offset, end), sourceStart: offset, sourceEnd: end,
      locations: locations.filter(location => Number.isInteger(location.offset) && Number.isInteger(location.end) && location.offset < end && location.end > offset) });
  }
  fragments.push(...parsed.images.map((image, index) => ({ kind: 'image', locator: image.name, imageIndex: index, image })));
  return { fragments, warnings: parsed.warnings, fileSha256: file.sha256, locations };
}
const fragmentSignatures = cache => cache.fragments.map(fragment => hash(fragment.kind === 'text'
  ? [fragment.kind, fragment.locator, fragment.text]
  : [fragment.kind, fragment.locator, fragment.imageIndex, fragment.image.source]));
function fragmentMetadata(folderId, file, index, fragment) {
  return { folderId, fileId: file.id, relativePath: file.relativePath, fileSha256: file.sha256, sourceId: `${file.id}:${index}`, version: file.version,
    ...(fragment ? { kind: fragment.kind, locator: fragment.locator,
      ...(Number.isInteger(fragment.sourceStart) ? { sourceStart: fragment.sourceStart } : {}),
      ...(Number.isInteger(fragment.sourceEnd) ? { sourceEnd: fragment.sourceEnd } : {}),
      ...(fragment.locations ? { locations: fragment.locations } : {}),
      ...(Number.isInteger(fragment.imageIndex) ? { imageIndex: fragment.imageIndex } : {}) } : {}) };
}
module.exports = { readDerivedCache, cacheIssue, buildMaterialCache, fragmentMetadata, fragmentSignatures };
