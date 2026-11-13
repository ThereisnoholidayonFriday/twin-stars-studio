const { hash } = require('./service-storage.cjs');

function materialVersionBinding(manifest) {
  return { version: 1, folderId: manifest?.id, files: (manifest?.files || []).map(file => ({
    id: file.id, relativePath: file.relativePath, version: file.version ?? null, sha256: file.sha256 ?? null,
    fragments: file.fragments ?? 0, cacheSha256: file.cacheSha256 ?? null, status: file.status,
  })).sort((a, b) => String(a.relativePath).localeCompare(String(b.relativePath))), warnings: manifest?.warnings || [] };
}
function assertMaterialVersionBinding(manifest, expected) {
  if (!expected) return;
  if (!manifest || manifest.status !== 'ready' || hash(materialVersionBinding(manifest)) !== hash(expected)) {
    throw Object.assign(new Error('已确认刷新后，关联资料的文件或解析版本发生变化。已停止读取新版本，请重新预览差异并确认。'), {
      category: 'validation', code: 'SOURCE_REFRESH_PREVIEW_STALE', folderId: expected.folderId,
    });
  }
}
module.exports = { materialVersionBinding, assertMaterialVersionBinding };
