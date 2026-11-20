const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { parseMaterial, supported, OFFICE_TEXT_VERSION } = require('./local-materials.cjs');
const { fileSizeIssue, assertMaterialSize } = require('./material-limits.cjs');
const { hash, id, within, atomic, read, pendingWrites } = require('./service-storage.cjs');
const { readDerivedCache, cacheIssue, buildMaterialCache, fragmentMetadata, fragmentSignatures } = require('./material-cache.cjs');
const { SOURCE_PROTOCOL, SOURCE_BATCH_SIZE } = require('./source-observer.cjs');
const { assertMaterialMemory } = require('./material-memory.cjs');
const { createMaterialImages } = require('./material-images.cjs');
const PARSER_VERSION = 'studio-materials-3';
const parserVersion = name => ( /\.(xlsx|docx|pptx)$/i.test(name) ? PARSER_VERSION + '-' + OFFICE_TEXT_VERSION : PARSER_VERSION) + (/\.(pdf|ai|docx?|xlsx?|pptx?|rtf|odt|ods|odp|zip|xmind)$/i.test(name) ? '-glm-ocr-v1' : '');
function sharedMaterialPaths(profile, files, { protocol, modelKey } = {}) {
  const root = path.join(profile, 'material-cache-v2');
  return files.flatMap(file => [path.join(root, 'parsed', hash([parserVersion(file.relativePath), file.sha256, file.relativePath]) + '.json'), ...Array.from({length:file.fragments || 0}, (_,index)=>path.join(root, 'facts', hash([protocol,modelKey,PARSER_VERSION,file.sha256,file.fragmentSignatures?.[index],index])+'.json'))]);
}
const recoveryMetadata = error => Object.fromEntries(['code','requestId','ownerRunId','ownerProjectId','consumerRunId','consumerProjectId','sourceTextKey','details'].filter(key=>error?.[key]!==undefined).map(key=>[key,error[key]]));
// The agent worker proxies materials back to the main process, sharing this
// queue with chat. Keys include the profile path; unrelated caches run in parallel.
const analysisQueues = new Map();
function waitForAnalysisTurn(previous, signal, onWaiting) {
  signal?.throwIfAborted();
  if (!previous) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let done = false, checking = false, ready = false;
    const finish = (callback, value) => {
      if (done) return;
      done = true; clearTimeout(firstCheck); clearInterval(timer); signal?.removeEventListener('abort', abort); callback(value);
    };
    const abort = () => finish(reject, signal.reason);
    const check = async () => {
      if (done || ready || checking) return;
      checking = true;
      try { await onWaiting(); } catch (error) { finish(reject, error); }
      finally { checking = false; if (ready) finish(resolve); }
    };
    // A queued runner has no AbortSignal over RPC. Its progress callback checks
    // durable pause intent and rejects if the worker has paused or disconnected.
    // Let a just-completed predecessor settle before displaying a waiting state.
    const firstCheck = setTimeout(check, 0), timer = setInterval(check, 1000);
    const acquired = () => {
      ready = true; clearTimeout(firstCheck); clearInterval(timer);
      // An outstanding RPC callback may still report a pause or disconnect.
      if (!checking) finish(resolve);
    };
    previous.then(acquired, acquired);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
// Both consumers cache only source-bound facts here, never a user-specific answer.
// Keep the established single-model key so completed project observations survive.
function materialObservationKey(analysis, vision) {
  const identity = model => model ? [model.id, model.baseUrl, model.modelId, model.protocol,
    ...(model.chatPath?.trim() ? [{ chatPath: model.chatPath.trim() }] : [])] : null;
  const text = identity(analysis), image = identity(vision);
  if (text && (!image || JSON.stringify(text) === JSON.stringify(image))) return [text];
  return ['material-facts-v1', { analysis: text, vision: image }];
}
function stopsMaterialAnalysis(error) {
  const result = error?.providerResult;
  const category = error?.category ?? error?.errorCategory ?? result?.errorCategory ?? result?.category;
  const status = Number(error?.httpStatus ?? error?.status ?? result?.httpStatus ?? result?.status);
  if (['authentication', 'permission', 'quota', 'rate_limit', 'configuration', 'provider', 'provider_timeout', 'unknown_submit', 'network', 'timeout'].includes(category)) return true;
  if ([401, 403, 408, 429].includes(status) || status >= 500) return true;
  // Explicit content errors may be isolated to one fragment. An unclassified
  // connection failure has no reliable response and must not fan out requests.
  if (error?.outputTruncated || error?.code === 'TEXT_NO_BODY' || ['context_limit', 'parameters', 'content', 'content_filter', 'content_policy', 'moderation', 'response'].includes(category)) return false;
  return !([400, 413, 422].includes(status) || (status >= 200 && status < 300));
}
function pausedAnalysis(error, signal) {
  return signal?.aborted || error?.name === 'AbortError' || ['PAUSED', 'STUDIO_PAUSED'].includes(error?.code) || error?.message === 'STUDIO_PAUSED';
}
async function fileHash(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
function createMaterialService(profile, folders, notify = () => {}) {
  const imageStore = createMaterialImages(profile);
  const base = path.join(profile, 'material-tasks'), running = new Map(), stopped = new Set();
  const sharedRoot = path.join(profile, 'material-cache-v2');
  const parsedPath = file => path.join(sharedRoot, 'parsed', hash([parserVersion(file.relativePath), file.sha256, file.relativePath]) + '.json');
  const manifestPath = key => path.join(base, id(key), 'manifest.json');
  async function preflight(folderId, projectId) {
    try {
      const { target } = await folders.resolve(folderId, '', projectId);
      const directory = await fs.opendir(target); await directory.close();
      return { readable: true, checkedAt: new Date().toISOString() };
    } catch (error) {
      if (error.category === 'authorization') throw error;
      throw Object.assign(new Error(`资料目录暂时无法读取（${error.code || 'IO_ERROR'}）。请检查目录是否存在、系统读取权限或文件占用；这不等于应用授权缺失。`), { code: error.code || 'SOURCE_UNREADABLE', category: 'parse' });
    }
  }
  async function save(task) { task.updatedAt = new Date().toISOString(); await atomic(manifestPath(task.id), task); notify({ service: 'materials', id: task.id }); }
  async function prepare(folderId) {
    id(folderId);
    if (running.has(folderId)) return running.get(folderId);
    const task = (async () => {
      assertMaterialMemory();
      stopped.delete(folderId);
      const { target: root } = await folders.resolve(folderId);
      const manifest = await readDerivedCache(manifestPath(folderId));
      const previous = manifest.value && Array.isArray(manifest.value.files) ? manifest.value : null;
      const state = { id: folderId, name: path.basename(root), status: 'scanning', files: [], warnings: [], parserVersion: PARSER_VERSION };
      if (manifest.issue || (manifest.value && !previous)) state.cacheRecovery = manifest.issue || '资料清单结构不完整，已重新扫描';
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
              const sizeIssue = fileSizeIssue(entry.name, stat.size);
              const contentHash = supported(entry.name) && !sizeIssue ? await fileHash(actual) : null;
              const version = hash([relativePath, contentHash || [stat.size, stat.mtimeMs], parserVersion(relativePath)]);
              const prior = previous?.files.find(f => f.version === version);
              const old = prior && ['parsed', 'partial'].includes(prior.status) ? prior : null;
              let item = old ? { ...old, sha256: contentHash, size: stat.size } : { id: hash(relativePath), relativePath, version, sha256: contentHash, size: stat.size, status: !supported(entry.name) ? 'unsupported' : sizeIssue ? 'failed' : 'pending', reason: sizeIssue || (supported(entry.name) ? '' : '暂不支持此格式') };
              if (prior?.expectedFragmentShape) item.expectedFragmentShape = prior.expectedFragmentShape;
              if (prior?.fragmentSignatures) item.fragmentSignatures = prior.fragmentSignatures;
              if (old) {
                const cached = await readDerivedCache(path.join(base, folderId, id(version) + '.json'));
                const issue = cached.issue || cacheIssue(cached.value, item);
                if (issue) item = { ...item, status: 'pending', cacheRecovery: issue, expectedFragmentShape: { fragments: old.fragments, characters: old.characters, images: old.images } };
                else {
                  item.cacheSha256 = hash(cached.value); item.fragmentSignatures = fragmentSignatures(cached.value);
                  // Verified legacy parsing is deterministic and contains no
                  // project rules; make it reusable without another Office render.
                  if (!await fs.stat(parsedPath(item)).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) await atomic(parsedPath(item), { version: parserVersion(item.relativePath), sha256: item.sha256, digest: hash(cached.value), cache: cached.value });
                }
              }
              state.files.push(item);
            } catch (e) {
              const relativePath = path.relative(root, file);
              state.files.push({ id: hash(relativePath), relativePath, status: 'failed', reason: e.message, fragments: 0 });
            }
          }
        }
      }
      await save(state); await walk(root); state.status = 'parsing'; await save(state);
      for (const file of state.files) {
        if (stopped.has(folderId)) break;
        if (file.status !== 'pending') continue;
        try {
          const { target } = await folders.resolve(folderId, file.relativePath);
          const sourceSize = (await fs.stat(target)).size;
          assertMaterialSize(file.relativePath, sourceSize);
          assertMaterialMemory(sourceSize);
          const bytes = await fs.readFile(target);
          if (file.sha256 && file.sha256 !== hash(bytes)) throw new Error('原文件在扫描后发生变化，请重新读取资料');
          file.sha256 = hash(bytes);
          const shared = await readDerivedCache(parsedPath(file));
          const envelope = shared.value;
          const reusable = envelope?.version === parserVersion(file.relativePath) && envelope.sha256 === file.sha256 && envelope.digest === hash(envelope.cache) && !cacheIssue(envelope.cache, { sha256: file.sha256 });
          const parsed = reusable ? null : await parseMaterial(bytes, file.relativePath, { renderOffice: true, fullText: true, ocrEnabled: false });
          const cached = reusable ? envelope.cache : buildMaterialCache(parsed, file);
          const characters = cached.fragments.reduce((sum, item) => sum + (item.text?.length || 0), 0), images = cached.fragments.filter(item => item.kind === 'image').length;
          // If a repair would renumber old parent fragments, do not attach old
          // successful notes to different content. Keep them untouched on disk.
          const expected = file.expectedFragmentShape;
          const signatures = fragmentSignatures(cached);
          if ((expected && ((Number.isInteger(expected.fragments) && expected.fragments !== cached.fragments.length) || (Number.isInteger(expected.characters) && expected.characters !== characters) || (Number.isInteger(expected.images) && expected.images !== images))) || (file.fragmentSignatures && JSON.stringify(file.fragmentSignatures) !== JSON.stringify(signatures))) throw new Error('重新解析结果与原片段内容不一致，已保留成功笔记，未复用到不同内容');
          file.fragments = cached.fragments.length; file.images = images; file.characters = characters; file.warnings = cached.warnings;
          file.fragmentSignatures = signatures;
          file.cacheSha256 = hash(cached);
          file.status = cached.warnings.length ? 'partial' : 'parsed';
          file.parseReused = reusable;
          delete file.reason;
          delete file.expectedFragmentShape;
          await atomic(path.join(base, folderId, file.version + '.json'), cached);
          if (!reusable) await atomic(parsedPath(file), { version: parserVersion(file.relativePath), sha256: file.sha256, digest: hash(cached), cache: cached });
        } catch (e) {
          if (e.code === 'MATERIAL_MEMORY_PRESSURE') { state.status = 'paused'; state.pauseReason = e.message; await save(state); throw e; }
          if (e.category === 'storage') throw e; file.status = 'failed'; file.reason = e.message; file.fragments = 0;
        }
        await save(state);
      }
      state.status = stopped.has(folderId) ? 'paused' : 'ready'; await save(state); return state;
    })().finally(() => running.delete(folderId));
    running.set(folderId, task); return task;
  }
  async function fragments(folderId, fileId, start = 0, count = 16, expectedVersion) {
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isInteger(count) || count < 1 || count > 16) throw new Error('资料片段范围无效');
    let state = (await readDerivedCache(manifestPath(id(folderId)))).value;
    if (!state || !Array.isArray(state.files)) state = await prepare(folderId);
    let file = state?.files.find(f => f.id === fileId);
    if (!file) throw new Error('资料片段不存在');
    if (expectedVersion && file.version !== expectedVersion) throw new Error('资料版本已变化，请重新读取');
    let cached = file.version ? await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json')) : { value: null };
    if (cached.issue || cacheIssue(cached.value, file)) {
      const version = file.version;
      state = await prepare(folderId); file = state.files.find(row => row.id === fileId);
      if (!file || file.version !== version) throw new Error('资料版本已变化，请重新读取');
      cached = await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json'));
    }
    const issue = cached.issue || cacheIssue(cached.value, file);
    if (issue || !['parsed', 'partial'].includes(file.status)) throw new Error(file.reason || issue || '资料解析尚未完成');
    return cached.value.fragments.slice(start, start + count).map((value, index) => ({ ...value, ...fragmentMetadata(folderId, file, start + index, value) }));
  }
  async function fragment(folderId, fileId, index) {
    if (!Number.isInteger(index) || index < 0) throw new Error('资料片段不存在');
    const value = (await fragments(folderId, fileId, index, 1))[0];
    if (!value) throw new Error('资料片段已过期');
    return value;
  }
  async function analyze(folderId, modelKey, analyzeFragment, signal, onProgress = () => {}, options = {}) {
    signal?.throwIfAborted();
    const notePath = path.join(base, id(folderId), 'notes-' + hash(modelKey) + '.json');
    // Share the model/protocol lane across projects: a second reader waits for
    // facts to be committed instead of paying twice for the same source.
    const shared = options.protocol === SOURCE_PROTOCOL;
    const resolved = path.resolve(shared ? path.join(sharedRoot, hash([modelKey, options.protocol])) : notePath), queueKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    const previous = analysisQueues.get(queueKey);
    let release;
    const finished = new Promise(resolve => { release = resolve; });
    const tail = (previous || Promise.resolve()).then(() => finished);
    analysisQueues.set(queueKey, tail);
    void tail.then(() => { if (analysisQueues.get(queueKey) === tail) analysisQueues.delete(queueKey); });
    try {
      await waitForAnalysisTurn(previous, signal, () => onProgress('等待正在读取的同一份资料，完成后复用', { folderId, queued: true }));
      signal?.throwIfAborted();
      return await analyzeNow(folderId, notePath, analyzeFragment, signal, onProgress, { ...options, shared, modelKey });
    } finally {
      // A cancelled waiter keeps its queue position until its predecessor exits.
      release();
    }
  }
  async function analyzeNow(folderId, notePath, analyzeFragment, signal, onProgress, options) {
    if ((await pendingWrites(path.join(base, id(folderId)))).length) throw Object.assign(new Error('资料缓存存在待提交结果，请先恢复本地保存；不会重新调用模型。'), { category: 'storage', code: 'SAVE_PENDING' });
    const state = await prepare(folderId);
    if (state.status !== 'ready') throw new Error('资料解析已暂停');
    require('./material-version-binding.cjs').assertMaterialVersionBinding(state, options.expectedManifest);
    let notes;
    try { notes = await read(notePath, {}); }
    catch (error) { if (error instanceof SyntaxError) throw new Error('阅读笔记缓存已损坏，原记录保留；未重新发送已完成的模型请求'); throw error; }
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('阅读笔记缓存格式不正确，原记录保留；未重新发送模型请求');
    const validNote = note => typeof note === 'string' ? !!note.trim() : !!note && typeof note === 'object' && !Array.isArray(note) && typeof note.observation === 'string' && !!note.observation.trim();
    const hasNote = key => validNote(notes[key]);
    const factPath = (file, index) => path.join(sharedRoot, 'facts', hash([options.protocol, options.modelKey, PARSER_VERSION, file.sha256, file.fragmentSignatures?.[index], index]) + '.json');
    let reusedShared = 0, newRequests = 0;
    if (options.shared) {
      for (const file of state.files) for (let index = 0; index < (file.fragments || 0); index++) {
        const key = `${file.version}:${index}`;
        if (hasNote(key)) continue;
        const { value } = await readDerivedCache(factPath(file, index));
        if (value?.protocol === SOURCE_PROTOCOL && value.digest === hash(value.note) && validNote(value.note)) { notes[key] = value.note; reusedShared++; }
      }
      if (reusedShared) await atomic(notePath, notes);
    }
    const output = [], coverage = [];
    const total = state.files.reduce((sum, file) => sum + (file.fragments || 0), 0);
    const cachedCounts = new Map(state.files.map(file => [file.version, Array.from({ length: file.fragments || 0 }, (_, index) => hasNote(`${file.version}:${index}`)).filter(Boolean).length]));
    let completed = [...cachedCounts.values()].reduce((sum, count) => sum + count, 0);
    let completedFiles = state.files.filter(file => file.fragments > 0 && cachedCounts.get(file.version) === file.fragments).length;
    const resuming = completed > 0;
    let stoppedError = null;
    for (const file of state.files) {
      let done = 0; const errors = [], failedFragments = [], batchFailures = new Map();
      let sourceCache, sourceError;
      if (file.fragments) {
        try {
          sourceCache = await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json'));
          if (sourceCache.issue || cacheIssue(sourceCache.value, file)) {
            await fragment(folderId, file.id, 0);
            const repaired = await read(manifestPath(folderId));
            const current = repaired.files.find(row => row.id === file.id);
            if (!current || current.version !== file.version) throw new Error('资料版本已变化，请重新读取');
            Object.assign(file, current);
            sourceCache = await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json'));
          }
          const issue = sourceCache.issue || cacheIssue(sourceCache.value, file);
          if (issue) throw new Error(issue);
        } catch (error) { sourceError = error; }
      }
      for (let index = 0; index < (file.fragments || 0); index++) {
        signal?.throwIfAborted();
        const key = `${file.version}:${index}`;
        const cached = hasNote(key);
        const progress = { folderId, folderName: state.name, file: file.relativePath, fragment: index + 1, fragments: file.fragments, total, completed, totalFiles: state.files.length, completedFiles, cached, reusedShared, requests: newRequests };
        await onProgress(`${cached ? '复用已完成' : stoppedError ? '待补读' : resuming ? '补读' : '读取'} ${file.relativePath} · ${index + 1}/${file.fragments}`, progress);
        let locator = `第 ${index + 1} 个片段`;
        try {
          if (sourceError) throw sourceError;
          const value = sourceCache?.value?.fragments[index];
          if (!value) throw new Error('资料片段已过期');
          const item = { ...value, ...fragmentMetadata(folderId, file, index, value) }; locator = item.locator;
          if (!cached) {
            if (batchFailures.has(index)) throw batchFailures.get(index);
            if (stoppedError) {
              const message = '服务分析已停止，保留待补读：' + stoppedError.message;
              failedFragments.push({ index: index + 1, locator, message, deferred: true });
              errors.push(`${locator}：${message}`);
              continue;
            }
            const indices = [index], items = [item];
            if (options.shared && options.batchSize > 1 && item.kind === 'image') {
              let bytes = item.image.source.length;
              for (let next = index + 1; next < file.fragments && items.length < Math.min(SOURCE_BATCH_SIZE, options.batchSize); next++) {
                const value = sourceCache.value.fragments[next];
                if (value.kind !== 'image' || hasNote(`${file.version}:${next}`)) break;
                if (bytes + value.image.source.length > 12 * 1024 * 1024) break;
                indices.push(next); items.push({ ...value, ...fragmentMetadata(folderId, file, next, value) }); bytes += value.image.source.length;
              }
            }
            let results;
            try {
              newRequests++;
              await onProgress(`读取 ${file.relativePath} · ${indices[0] + 1}${items.length > 1 ? '–' + (indices.at(-1) + 1) : ''}/${file.fragments}`, { ...progress, batchSize: items.length, requests: newRequests });
              const result = await analyzeFragment(items.length > 1 ? items : item);
              results = items.length > 1 ? result : [result];
              if (!Array.isArray(results) || results.length !== items.length || results.some(note => !validNote(note))) throw Object.assign(new Error('资料片段没有返回有效正文，已保留其他成功笔记，可补读此片段'), { category: 'response' });
            } catch (error) {
              indices.forEach(i => batchFailures.set(i, error));
              if (!pausedAnalysis(error, signal) && stopsMaterialAnalysis(error)) stoppedError = error;
              throw error;
            }
            const additions = Object.fromEntries(indices.map((i, n) => [`${file.version}:${i}`, results[n]]));
            try {
              await atomic(notePath, { ...notes, ...additions });
              Object.assign(notes, additions);
              if (options.shared) for (let n = 0; n < indices.length; n++) {
                // Only explicitly pure observations can escape project scope.
                if (results[n]?.protocol === SOURCE_PROTOCOL) await atomic(factPath(file, indices[n]), { protocol: SOURCE_PROTOCOL, digest: hash(results[n]), note: results[n] });
              }
            }
            catch (error) { stoppedError = Object.assign(new Error('阅读结果未能保存到本机，已停止后续请求：' + error.message), { code: 'CACHE_WRITE_FAILED', category: 'storage' }); throw stoppedError; }
            completed += indices.length;
            const count = cachedCounts.get(file.version) + indices.length; cachedCounts.set(file.version, count);
            if (count === file.fragments) completedFiles++;
          }
          output.push({ source: `${file.relativePath} [${index + 1}]`, ...fragmentMetadata(folderId, file, index, item), note: notes[key] }); done++;
          await onProgress(`${cached ? '已复用' : '已读取'} ${file.relativePath} · ${index + 1}/${file.fragments}`, { ...progress, completed, completedFiles });
        } catch (e) {
          if (pausedAnalysis(e, signal)) throw e;
          failedFragments.push({ index: index + 1, locator, message: e.message, category: e.category || e.errorCategory, httpStatus: e.httpStatus, ...recoveryMetadata(e) });
          errors.push(`${locator}：${e.message}`);
        }
      }
      const empty = supported(file.relativePath) && !file.fragments;
      const coverageStatus = file.status === 'unsupported' ? 'unsupported' : file.status === 'failed' ? 'parse_failed' : empty ? 'empty' : failedFragments.length ? (failedFragments.every(row => row.deferred) ? 'deferred' : 'analysis_failed') : file.status === 'partial' ? 'partial' : done === file.fragments ? 'analyzed' : 'pending';
      coverage.push({ folderId, fileId: file.id, fileSha256: file.sha256, version: file.version, file: file.relativePath, relativePath: file.relativePath, total: file.fragments || 0, analyzed: done, failedFragments, readError: file.status === 'failed' || empty || errors.length > 0, parseStatus: file.status, coverageStatus, status: file.status === 'parsed' && done === file.fragments && !empty ? 'analyzed' : 'partial', warnings: [...(file.warnings || []), ...(file.reason ? [file.reason] : empty ? ['未提取到可读取的正文或图片'] : []), ...errors] });
    }
    return { notes: output, coverage, warnings: state.warnings, failure: coverage.flatMap(row => row.failedFragments || []).find(row => !row.deferred), ...(stoppedError ? { analysisStopped: { message: stoppedError.message, category: stoppedError.category || stoppedError.errorCategory || stoppedError.providerResult?.errorCategory, httpStatus: stoppedError.httpStatus || stoppedError.providerResult?.httpStatus, ...recoveryMetadata(stoppedError) } } : {}), complete: !state.warnings.length && coverage.every(f => f.status === 'analyzed') };
  }
  // Export only an authorized, version-checked file. One file per IPC request keeps
  // a large folder from becoming one unbounded base64 payload.
  async function extract({ folderId, projectId, fileId, version, imageDelivery, includeSource = true }) {
    if (!projectId) throw new Error('缺少项目范围');
    await folders.resolve(folderId, '', projectId);
    let state = (await readDerivedCache(manifestPath(id(folderId)))).value;
    if (!state || !Array.isArray(state.files)) state = await prepare(folderId);
    let file = state?.files.find(row => row.id === fileId && row.version === version);
    if (!file || !['parsed', 'partial'].includes(file.status)) throw new Error('资料版本已变化或尚未解析，请重新提取');
    const { target } = await folders.resolve(folderId, file.relativePath, projectId);
    const stat = await fs.stat(target);
    assertMaterialSize(file.relativePath, stat.size);
    assertMaterialMemory(stat.size);
    const bytes = await fs.readFile(target);
    if (!file.sha256 || hash(bytes) !== file.sha256) throw new Error('原文件已变化，请重新提取');
    let cached = await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json'));
    if (cached.issue || cacheIssue(cached.value, file)) {
      state = await prepare(folderId);
      file = state.files.find(row => row.id === fileId && row.version === version);
      if (!file || !['parsed', 'partial'].includes(file.status)) throw new Error(file?.reason || '资料版本已变化或尚未解析，请重新提取');
      cached = await readDerivedCache(path.join(base, id(folderId), id(file.version) + '.json'));
    }
    const issue = cached.issue || cacheIssue(cached.value, file);
    if (issue) throw new Error(issue);
    const parsed = cached.value;
    const images = [];
    for (const [fragmentIndex, item] of parsed.fragments.entries()) {
      if (item.kind !== 'image') continue;
      const metadata = fragmentMetadata(folderId, file, fragmentIndex, item);
      if (/\.(png|jpe?g|webp|tiff?|bmp|gif)$/i.test(file.relativePath)) {
        const sharp = require('sharp');
        const info = await sharp(bytes, { limitInputPixels: 80000000 }).metadata();
        // Preserve native compressed still images instead of inflating every JPEG.
        let data = bytes, extension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[info.format];
        let width = info.width, height = info.height;
        if (!extension || (info.pages || 1) > 1 || (info.orientation || 1) !== 1) {
          assertMaterialMemory(bytes.length, info.width * (info.pageHeight || info.height));
          const png = await sharp(bytes, { page: item.imageIndex, pages: 1, limitInputPixels: 80000000 }).rotate().png().toBuffer({ resolveWithObject: true });
          data = png.data; extension = 'png'; width = png.info.width; height = png.info.height;
        }
        const source = imageDelivery === 'local' ? await imageStore.save(data, extension) : `data:image/${extension === 'jpg' ? 'jpeg' : extension};base64,${data.toString('base64')}`;
        images.push({ ...item.image, ...metadata, source, width, height });
        continue;
      }
      const match = /^data:image\/[^;]+;base64,(.+)$/s.exec(item.image.source);
      if (!match) throw new Error('资料图片没有可保存的本地内容');
      const data = Buffer.from(match[1], 'base64');
      const info = await require('sharp')(data, { limitInputPixels: 80000000 }).metadata();
      const extension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[info.format];
      const source = imageDelivery === 'local' && extension ? await imageStore.save(data, extension) : item.image.source;
      images.push({ ...item.image, ...metadata, source, width: info.width, height: info.height });
    }
    return { file, sourceData: includeSource ? bytes.toString('base64') : '', content: parsed.fragments.filter(row => row.kind === 'text').map(row => row.text).join(''), locations: parsed.locations || [], textFragments: parsed.fragments.flatMap((item, index) => item.kind === 'text' ? [{ ...item, ...fragmentMetadata(folderId, file, index, item) }] : []), images };
  }
  return { preflight, prepare, analyze, fragment, fragments, extract, status: folderId => read(manifestPath(folderId)), stop: folderId => stopped.add(id(folderId)) };
}
module.exports = { createMaterialService, materialObservationKey, PARSER_VERSION, sharedMaterialPaths };
