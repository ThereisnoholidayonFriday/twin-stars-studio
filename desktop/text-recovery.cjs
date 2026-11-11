const fs = require('node:fs/promises');
const path = require('node:path');
const { read, id } = require('./service-storage.cjs');
// Inspect once at run entry, before a new prompt/protocol can bypass an old
// ambiguous checkpoint. A saved receipt is consumed by the owning text cache.
async function assertTextRequestsResolved(root) {
  for (const name of await fs.readdir(path.join(root, 'checkpoints')).catch(error => { if (error.code === 'ENOENT') return []; throw error; })) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const saved = await read(path.join(root, 'checkpoints', name));
    if (!['requesting', 'unknown'].includes(saved?.requestState)) continue;
    const requestId = id(saved.requestId);
    const receipt = await read(path.join(root, 'text-results', requestId + '.json'));
    const part = receipt ? null : await read(path.join(root, 'text-results', requestId + '-part.json'));
    if (receipt?.requestId === requestId && receipt.complete && typeof receipt.text === 'string' && receipt.text.trim() || part?.requestId === requestId && part.outputTruncated === false && typeof part.text === 'string' && part.text.trim()) continue;
    throw Object.assign(new Error('原文字请求结果待核对；更新流程或提示词不能自动重发，请先核对原请求'), { category: 'unknown_submit', code: 'TEXT_RESULT_UNKNOWN', requestId });
  }
}
module.exports = { assertTextRequestsResolved };
