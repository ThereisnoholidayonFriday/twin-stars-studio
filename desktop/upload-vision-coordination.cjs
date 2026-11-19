const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, read, hash, id } = require('./service-storage.cjs');
const error = (code, message) => Object.assign(new Error(message), { code, category: 'storage' });
const busy = () => error('UPLOAD_VISION_BUSY', '此资料正在另一执行进程读取或恢复，未追加视觉请求。');
const invalid = () => error('UPLOAD_VISION_COORDINATION_INVALID', '视觉请求协调记录不可校验，已停止新请求，请保留原记录核对。');
function validLock(value) { return value && Number.isSafeInteger(value.pid) && value.pid > 0 && /^[a-f0-9-]{36}$/.test(value.nonce || ''); }
async function recoverDeadLock(file) {
  // A recovery mutex prevents two reapers from unlinking a newly acquired lock.
  const guard = file + '.recovery'; let handle;
  try { handle = await fs.open(guard, 'wx'); } catch (cause) { if (cause.code === 'EEXIST') throw busy(); throw cause; }
  try {
    let previous; try { previous = await read(file); } catch { throw invalid(); }
    if (!previous) return;
    if (!validLock(previous)) throw invalid();
    try { process.kill(previous.pid, 0); throw busy(); } catch (cause) { if (cause.code !== 'ESRCH') throw cause; }
    let current; try { current = await read(file); } catch { throw invalid(); }
    if (!current) return;
    if (current.pid !== previous.pid || current.nonce !== previous.nonce) throw busy();
    await fs.unlink(file);
  } finally { await handle.close(); await fs.unlink(guard); }
}
async function acquire(file) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let handle;
  try { handle = await fs.open(file, 'wx'); }
  catch (cause) { if (cause.code !== 'EEXIST') throw cause; await recoverDeadLock(file); try { handle = await fs.open(file, 'wx'); } catch (retry) { if (retry.code === 'EEXIST') throw busy(); throw retry; } }
  const record = { pid: process.pid, nonce: crypto.randomUUID(), createdAt: new Date().toISOString() };
  // An interrupted/incomplete lock remains blocked, never expires by wall time.
  try { await handle.writeFile(JSON.stringify(record)); await handle.sync(); } finally { await handle.close(); }
  return async () => { const current = await read(file); if (!current || current.pid !== record.pid || current.nonce !== record.nonce) throw invalid(); await fs.unlink(file); };
}
function createUploadVisionCoordination(profile) {
  async function withClaim({ projectId, documentId, sourceVersion }, work) {
    id(projectId); id(documentId);
    if (!/^[a-f0-9]{64}$/.test(sourceVersion || '')) throw invalid();
    const root = path.join(profile, 'upload-vision-coordination');
    const sourceKey = hash([projectId, sourceVersion]);
    const locks = [path.join(root, 'locks', 'document-' + hash([projectId, documentId]) + '.json'), path.join(root, 'locks', 'source-' + sourceKey + '.json')].sort();
    const releases = []; let active = false;
    try {
      for (const lock of locks) releases.push(await acquire(lock));
      active = true;
      const file = path.join(root, 'sources', sourceKey + '.json');
      const assertActive = () => { if (!active) throw invalid(); };
      const readSourceState = async () => {
        assertActive(); const value = await read(file);
        if (!value) return null;
        if (value.projectId !== projectId || value.sourceVersion !== sourceVersion || !['requesting', 'unknown', 'ready'].includes(value.status) || !Number.isSafeInteger(value.coordinationRevision) || value.coordinationRevision < 1) throw invalid();
        try { id(value.documentId); id(value.ownerRunId); } catch { throw invalid(); }
        return value;
      };
      const writeSourceState = async value => {
        assertActive();
        if (!value || value.projectId !== undefined && value.projectId !== projectId || value.sourceVersion !== undefined && value.sourceVersion !== sourceVersion || !['requesting', 'unknown', 'ready'].includes(value.status)) throw invalid();
        try { id(value.documentId); } catch { throw invalid(); }
        const previous = await readSourceState();
        if (previous && ['requesting', 'unknown'].includes(previous.status) && (previous.documentId !== value.documentId || previous.ownerRunId !== value.ownerRunId)) throw error('UPLOAD_VISION_PENDING_OWNER', '同一原件仍有未决视觉请求，不能换资料编号或所属任务覆盖。');
        if (previous && ['requesting', 'unknown'].includes(previous.status) && ['modelKey', 'sourceTextKey', 'requestKind', 'maxCheckpointKey'].some(key => previous[key] !== undefined && previous[key] !== value[key])) throw error('UPLOAD_VISION_PENDING_OWNER', '原件仍有未决请求，不能改变原请求模型或来源标识。');
        const next = { ...value, projectId, sourceVersion, coordinationRevision: (previous?.coordinationRevision || 0) + 1 };
        if (!Number.isSafeInteger(next.coordinationRevision)) throw invalid();
        await atomic(file, next); return next;
      };
      return await work({ readSourceState, writeSourceState });
    } finally {
      active = false;
      let releaseError;
      for (const release of releases.reverse()) { try { await release(); } catch (cause) { releaseError ||= cause; } }
      if (releaseError) throw releaseError;
    }
  }
  return { withClaim };
}
module.exports = { createUploadVisionCoordination };
