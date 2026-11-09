const MiB = 1024 * 1024;
const OFFICE = /\.(xlsx|pptx|docx)$/i;

// Office packages often contain many compressed product photographs. Their
// archive has separate expansion limits; text and other formats keep 50 MiB.
function fileSizeLimit(name) {
  return (OFFICE.test(name) ? 256 : 50) * MiB;
}
function fileSizeIssue(name, size) {
  if (!Number.isSafeInteger(size) || size < 0) return '文件大小无效';
  return size > fileSizeLimit(name)
    ? `单文件超过 ${fileSizeLimit(name) / MiB} MB 解析保护限制`
    : '';
}
function assertMaterialSize(name, size) {
  const issue = fileSizeIssue(name, size);
  if (issue) throw new Error(issue);
}

module.exports = { fileSizeLimit, fileSizeIssue, assertMaterialSize };
