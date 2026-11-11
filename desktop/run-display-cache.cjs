const fs = require('node:fs/promises');

// Status polling needs names/counts and workflow state, never the input project's
// original pixels. Keep a small read-only projection, invalidated by file version.
function projectRunForDisplay(job) {
  if (!job) return job;
  const input = job.input || job.inputPreview;
  return {
    ...job,
    input: {
      linkedFolder: input?.linkedFolder,
      linkedFolders: input?.linkedFolders,
      documents: input?.documents?.map(({ id, deletedAt, archivedAt }) => ({ id, deletedAt, archivedAt })),
    },
    evidenceImages: job.evidenceImages?.map(() => null),
    models: job.models?.map(({ id, name, modelId }) => ({ id, name, modelId })),
  };
}

function createRunDisplayReader({ readFile = fs.readFile, stat = file => fs.stat(file, { bigint: true }), limit = 8, select = projectRunForDisplay } = {}) {
  const cache = new Map(), pending = new Map();
  const version = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
  async function load(file) {
    let before;
    try { before = version(await stat(file)); }
    catch (error) { cache.delete(file); if (error.code === 'ENOENT') return null; throw error; }
    const saved = cache.get(file);
    if (saved?.version === before) { cache.delete(file); cache.set(file, saved); return saved.value; }
    cache.delete(file);
    const value = select(JSON.parse(await readFile(file, 'utf8')));
    // Concurrent atomic writes remain authoritative; never cache a mixed version.
    if (version(await stat(file)) === before) {
      cache.set(file, { version: before, value });
      while (cache.size > limit) cache.delete(cache.keys().next().value);
    }
    return value;
  }
  return async file => {
    let task = pending.get(file);
    if (!task) {
      task = load(file).finally(() => { if (pending.get(file) === task) pending.delete(file); });
      pending.set(file, task);
    }
    // Callers may derive temporary blocked/error labels; do not poison the cache.
    return structuredClone(await task);
  };
}
module.exports = { createRunDisplayReader, projectRunForDisplay };
