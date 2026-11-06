const fs = require('node:fs/promises');
const path = require('node:path');
const { parseMaterial, supported } = require('./local-materials.cjs');
const { hash, id, within, atomic, read } = require('./service-storage.cjs');
const PARSER_VERSION = 'studio-materials-3';
function createMaterialService(profile, folders, notify = () => {}) {
  const base = path.join(profile, 'material-tasks'), running = new Map(), stopped = new Set();
  const manifestPath = key => path.join(base, id(key), 'manifest.json');
  async function save(task) { task.updatedAt = new Date().toISOString(); await atomic(manifestPath(task.id), task); notify({ service: 'materials', id: task.id }); }
  async function prepare(folderId) {
    id(folderId);
    if (running.has(folderId)) return running.get(folderId);
    const task = (async () => {
      stopped.delete(folderId);
      const { target: root } = await folders.resolve(folderId);
      const previous = await read(manifestPath(folderId));
      const state = { id: folderId, name: path.basename(root), status: 'scanning', files: [], warnings: [], parserVersion: PARSER_VERSION };
      async function walk(dir) {
        let entries;
        try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (e) { state.warnings.push(`${path.relative(root, dir)}：无法扫描 ${e.code}`); return; }
        for (const entry of entries) {
          if (stopped.has(folderId)) return;
          if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name.startsWith('~$')) continue;
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) await walk(file);
          else if (entry.isFile()) {
            try {
              const actual = await fs.realpath(file); within(root, path.relative(root, actual));
              const stat = await fs.stat(actual), relativePath = path.relative(root, actual);
              const contentHash = stat.size <= 50 * 1024 * 1024 ? hash(await fs.readFile(actual)) : null;
              const version = hash([relativePath, contentHash || [stat.size, stat.mtimeMs], PARSER_VERSION]);
              const old = previous?.files.find(f => f.version === version && ['parsed', 'partial'].includes(f.status));
              state.files.push(old || { id: hash(relativePath), relativePath, version, size: stat.size, status: supported(entry.name) && stat.size <= 50 * 1024 * 1024 ? 'pending' : 'unsupported', reason: stat.size > 50 * 1024 * 1024 ? '单文件超过 50 MB 解析保护限制' : supported(entry.name) ? '' : '暂不支持此格式' });
            } catch (e) { state.warnings.push(`${entry.name}：${e.message}`); }
          }
        }
      }
      await save(state); await walk(root); state.status = 'parsing'; await save(state);
      for (const file of state.files) {
        if (stopped.has(folderId)) break;
        if (file.status !== 'pending') continue;
        try {
          const { target } = await folders.resolve(folderId, file.relativePath);
          const bytes = await fs.readFile(target);
          file.sha256 = hash(bytes);
          const parsed = await parseMaterial(bytes, file.relativePath, { renderOffice: true });
          const fragments = [];
          for (let offset = 0; offset < parsed.content.length; offset += 12000) fragments.push({ kind: 'text', locator: `${file.relativePath} 字符 ${offset + 1}–${Math.min(offset + 12000, parsed.content.length)}`, text: parsed.content.slice(offset, offset + 12000) });
          fragments.push(...parsed.images.map((image, index) => ({ kind: 'image', locator: image.name, imageIndex: index, image })));
          file.fragments = fragments.length; file.images = parsed.images.length; file.characters = parsed.content.length; file.warnings = parsed.warnings;
          file.status = parsed.warnings.length ? 'partial' : 'parsed';
          await atomic(path.join(base, folderId, file.version + '.json'), { fragments, warnings: parsed.warnings });
        } catch (e) { file.status = 'failed'; file.reason = e.message; }
        await save(state);
      }
      state.status = stopped.has(folderId) ? 'paused' : 'ready'; await save(state); return state;
    })().finally(() => running.delete(folderId));
    running.set(folderId, task); return task;
  }
  async function fragment(folderId, fileId, index) {
    const state = await read(manifestPath(folderId));
    const file = state?.files.find(f => f.id === fileId);
    if (!file || !Number.isInteger(index) || index < 0) throw new Error('资料片段不存在');
    const parsed = await read(path.join(base, id(folderId), id(file.version) + '.json'));
    const value = parsed?.fragments[index]; if (!value) throw new Error('资料片段已过期');
    return { ...value, sourceId: `${file.id}:${index}`, version: file.version };
  }
  async function analyze(folderId, modelKey, analyzeFragment, signal, onProgress = () => {}) {
    const state = await prepare(folderId);
    if (state.status !== 'ready') throw new Error('资料解析已暂停');
    const notePath = path.join(base, id(folderId), 'notes-' + hash(modelKey) + '.json');
    const notes = await read(notePath, {}), output = [], coverage = [];
    const total = state.files.reduce((sum, file) => sum + (file.fragments || 0), 0);
    for (const file of state.files) {
      let done = 0; const errors = [];
      for (let index = 0; index < (file.fragments || 0); index++) {
        signal?.throwIfAborted();
        const key = `${file.version}:${index}`;
        const progress = { folderId, folderName: state.name, file: file.relativePath, fragment: index + 1, fragments: file.fragments, total, completed: output.length, totalFiles: state.files.length, completedFiles: coverage.length, cached: !!notes[key] };
        await onProgress(`读取 ${file.relativePath} · ${index + 1}/${file.fragments}`, progress);
        try {
          if (!notes[key]) { notes[key] = await analyzeFragment(await fragment(folderId, file.id, index)); await atomic(notePath, notes); }
          output.push({ source: `${file.relativePath} [${index + 1}]`, sourceId: `${file.id}:${index}`, fileSha256: file.sha256, version: file.version, note: notes[key] }); done++;
          await onProgress(`已读取 ${file.relativePath} · ${index + 1}/${file.fragments}`, { ...progress, completed: output.length, completedFiles: coverage.length + (index + 1 === file.fragments ? 1 : 0) });
        } catch (e) { if (signal?.aborted || e.message === 'STUDIO_PAUSED') throw e; errors.push(e.message); }
      }
      coverage.push({ file: file.relativePath, total: file.fragments || 0, analyzed: done, readError: file.status === 'failed' || errors.length > 0, status: file.status === 'parsed' && done === file.fragments ? 'analyzed' : 'partial', warnings: [...(file.warnings || []), ...(file.reason ? [file.reason] : []), ...errors] });
    }
    return { notes: output, coverage, warnings: state.warnings, complete: !state.warnings.length && coverage.every(f => f.status === 'analyzed') };
  }
  // Export only an authorized, version-checked file. One file per IPC request keeps
  // a large folder from becoming one unbounded base64 payload.
  async function extract({ folderId, projectId, fileId, version }) {
    if (!projectId) throw new Error('缺少项目范围');
    await folders.resolve(folderId, '', projectId);
    const state = await read(manifestPath(id(folderId)));
    const file = state?.files.find(row => row.id === fileId && row.version === version);
    if (!file || !['parsed', 'partial'].includes(file.status)) throw new Error('资料版本已变化或尚未解析，请重新提取');
    const { target } = await folders.resolve(folderId, file.relativePath, projectId);
    const stat = await fs.stat(target);
    if (stat.size > 50 * 1024 * 1024) throw new Error('单文件超过 50 MB');
    const bytes = await fs.readFile(target);
    if (!file.sha256 || hash(bytes) !== file.sha256) throw new Error('原文件已变化，请重新提取');
    const parsed = await read(path.join(base, id(folderId), id(file.version) + '.json'));
    if (!parsed?.fragments) throw new Error('资料缓存缺失，请重新解析');
    const images = [];
    for (const item of parsed.fragments.filter(row => row.kind === 'image')) {
      if (/\.(png|jpe?g|webp|tiff?|bmp|gif)$/i.test(file.relativePath)) {
        const png = await require('sharp')(bytes, { page: item.imageIndex, pages: 1, limitInputPixels: 80000000 }).rotate().png().toBuffer({ resolveWithObject: true });
        images.push({ name: item.image.name, imageIndex: item.imageIndex, source: 'data:image/png;base64,' + png.data.toString('base64'), width: png.info.width, height: png.info.height });
        continue;
      }
      const match = /^data:image\/[^;]+;base64,(.+)$/s.exec(item.image.source);
      if (!match) throw new Error('资料图片没有可保存的本地内容');
      const info = await require('sharp')(Buffer.from(match[1], 'base64')).metadata();
      images.push({ ...item.image, imageIndex: item.imageIndex, width: info.width, height: info.height });
    }
    return { file, sourceData: bytes.toString('base64'), content: parsed.fragments.filter(row => row.kind === 'text').map(row => row.text).join(''), images };
  }
  return { prepare, analyze, fragment, extract, status: folderId => read(manifestPath(folderId)), stop: folderId => stopped.add(id(folderId)) };
}
module.exports = { createMaterialService, PARSER_VERSION };
