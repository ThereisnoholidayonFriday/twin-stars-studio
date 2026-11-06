const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const id = value => { if (typeof value !== 'string' || !/^[\w.-]{1,160}$/.test(value) || value === '.' || value === '..') throw new Error('无效标识'); return value; };
const within = (root, relative) => { const target = path.resolve(root, relative); const rel = path.relative(root, target); if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('路径超出授权范围'); return target; };
async function atomicBytes(file, bytes) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  let handle;
  try {
    handle = await fs.open(temp, 'wx');
    await handle.writeFile(bytes); await handle.sync();
    await handle.close(); handle = undefined;
    await fs.rename(temp, file);
  } finally { await handle?.close(); await fs.rm(temp, { force: true }); }
}
const atomic = (file, value) => atomicBytes(file, JSON.stringify(value, null, 2));
async function read(file, fallback = null) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } }
module.exports = { hash, id, within, atomic, atomicBytes, read };
