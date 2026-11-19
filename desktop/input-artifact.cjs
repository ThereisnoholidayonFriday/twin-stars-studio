const path = require('node:path');
const { atomic, read, hash, within } = require('./service-storage.cjs');
const references = new WeakMap();
// Immutable input lives beside the small mutable state. A saved state is never
// allowed to reference bytes that have not been durably committed first.
async function externalizeInput(root, record) {
  if (record.input === undefined) return record;
  const known = record.input && typeof record.input === 'object' ? references.get(record.input) : null;
  const sha256 = known?.root === root ? known.sha256 : hash(record.input), relative = `inputs/request-${sha256}.json`;
  // A serialized reference alone is not proof the payload exists. Legacy
  // migration must durably write inline bytes before dropping them from state.
  if (known?.root !== root || known.sha256 !== sha256 || record.inputRef?.sha256 !== sha256) await atomic(within(root, relative), record.input);
  if (record.input && typeof record.input === 'object') references.set(record.input, { root, sha256 });
  const { input, ...metadata } = record;
  metadata.inputRef = { path: relative, sha256 };
  record.inputRef = metadata.inputRef;
  return metadata;
}
async function hydrateInput(root, record) {
  if (!record || record.input !== undefined || !record.inputRef) return record;
  const ref = record.inputRef;
  if (!/^inputs\/request-[a-f0-9]{64}\.json$/.test(ref.path) || path.basename(ref.path) !== `request-${ref.sha256}.json`) throw new Error('任务输入引用无效');
  const input = await read(within(root, ref.path));
  if (!input || hash(input) !== ref.sha256) throw new Error('任务原始输入缺失或已改变；未提交新的请求');
  references.set(input, { root, sha256: ref.sha256 });
  return { ...record, input };
}
module.exports = { externalizeInput, hydrateInput };
