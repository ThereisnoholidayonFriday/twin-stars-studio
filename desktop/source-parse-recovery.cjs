const { hash } = require('./service-storage.cjs');

// Match the old parser's signed file version, never the presence of an entity
// in user text: a literal "&#10;" in a current document is valid evidence.
function sourceParseRecovery(records = []) {
  const files = [...new Set(records.filter(row => {
    const name = row.relativePath || row.file;
    return typeof name === 'string' && /\.(xlsx|docx|pptx)$/i.test(name)
      && typeof row.fileSha256 === 'string'
      && row.version === hash([name, row.fileSha256, 'studio-materials-3']);
  }).map(row => row.relativePath || row.file))];
  if (!files.length) return null;
  return Object.assign(new Error(`旧版 Office 解析记录需要更新：${files.join('、')}。旧记录可能把换行保存为字符实体，重复生成不能修复来源。请更新资料后恢复。`), {
    category: 'validation', code: 'SOURCE_PARSE_OUTDATED',
  });
}

module.exports = { sourceParseRecovery };
