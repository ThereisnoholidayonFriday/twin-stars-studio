const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const id = value => { if (typeof value !== 'string' || !/^[\w.-]{1,160}$/.test(value) || value === '.' || value === '..') throw new Error('无效标识'); return value; };
const within = (root, relative) => { const target = path.resolve(root, relative); const rel = path.relative(root, target); if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('路径超出授权范围'); return target; };
const writes = new Map();
async function writeBytes(file, bytes) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  let handle;
  try {
    handle = await fs.open(temp, 'wx');
    await handle.writeFile(bytes); await handle.sync();
    await handle.close(); handle = undefined;
    for (let attempt = 0; ; attempt++) {
      try { await fs.rename(temp, file); break; }
      catch (cause) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(cause.code) || attempt >= 5) {
          const error = new Error(`任务资料未能保存（${cause.code || 'IO_ERROR'}）。原文件已保留，请关闭占用文件的程序、检查磁盘权限后重试。`, { cause });
          error.code = cause.code;
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 40 * 2 ** attempt));
      }
    }
  } finally { await handle?.close().catch(() => {}); await fs.rm(temp, { force: true }).catch(() => {}); }
}
function atomicBytes(file, bytes) {
  const key = path.resolve(file);
  // Serialize writes to the same checkpoint; an older write must never replace a newer one.
  const next = (writes.get(key) || Promise.resolve()).catch(() => {}).then(() => writeBytes(key, bytes));
  writes.set(key, next);
  const cleanup = () => { if (writes.get(key) === next) writes.delete(key); };
  next.then(cleanup, cleanup);
  return next;
}
const atomic = (file, value) => atomicBytes(file, JSON.stringify(value, null, 2));
async function read(file, fallback = null) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } }
module.exports = { hash, id, within, atomic, atomicBytes, read };
