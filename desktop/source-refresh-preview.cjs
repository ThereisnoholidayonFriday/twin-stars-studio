const fs = require('node:fs/promises');
const path = require('node:path');
const { hash, id, within } = require('./service-storage.cjs');
const { hydrateInput } = require('./input-artifact.cjs');
const { parseMaterial, OFFICE_TEXT_VERSION } = require('./local-materials.cjs');
const { sourceParseRecovery } = require('./source-parse-recovery.cjs');
const { inferMaterialRole } = require('../server/materialRole.mjs');
const { materialObservationKey } = require('./material-service.cjs');
const { supportsModelTask } = require('../server/modelCapabilities.mjs');

const VERSION = 'source-refresh-preview-1';
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => hash(JSON.stringify(canonical(value)));
const normalPath = value => String(value || '').replace(/\\/g, '/');
const active = item => item && !item.deletedAt && !item.archivedAt;
const foldersOf = project => project.linkedFolders || (project.linkedFolder ? [project.linkedFolder] : []);
const documentsOf = project => ['documents', 'brandDocuments', 'brandFontDocuments', 'brandLogoDocuments', 'researchDocuments']
  .flatMap(group => (project[group] || []).filter(active).map(document => ({ ...document, inputGroup: group })));
const documentKey = document => `document:${document.id || `${document.inputGroup}:${document.name}`}`;
const folderKey = (folderId, relativePath) => `folder:${folderId}:${normalPath(relativePath)}`;
const assetKey = asset => `asset:${asset.id}`;
const shortError = error => `${error.code || 'READ_ERROR'}: ${String(error.message || error).slice(0, 500)}`;

async function readSnapshot(root, relative) {
  try {
    const bytes = await fs.readFile(within(root, relative));
    try { return { value: JSON.parse(bytes.toString('utf8')), sha256: hash(bytes), path: relative }; }
    catch (error) { return { sha256: hash(bytes), path: relative, error: `旧记录 JSON 无法读取：${relative}` }; }
  } catch (error) {
    return { path: relative, missing: error.code === 'ENOENT', error: `旧记录不可读取：${relative}（${error.code || 'READ_ERROR'}）` };
  }
}

function fileRecord(key, file, source = 'folder') {
  return { key, source, name: file.relativePath || file.name || key, folderId: file.folderId,
    fileId: file.id || file.fileId, fileSha256: file.sha256 || file.fileSha256,
    version: file.version, materialRole: file.materialRole || 'unspecified',
    parseStatus: file.status, warnings: [...(file.warnings || [])], fragments: [], imageRefs: [],
    ...(file.reason || file.readError ? { error: file.reason || '旧资料读取未完成' } : {}) };
}

function describeFile(file) {
  if (!file) return null;
  const textFragments = file.fragments.filter(row => typeof row.text === 'string');
  const text = textFragments.map(row => row.text).join('');
  const locations = textFragments.flatMap(row => row.locations || []).filter(row => row && typeof row === 'object');
  return { ...file, text, textHash: hash(text), textCharacters: text.length,
    fragmentHash: fingerprint(file.fragments.map(({ image, ...row }) => ({ ...row, ...(image ? { imageHash: hash(image.source || image.bytes || '') } : {}) }))),
    images: file.imageRefs.length,
    locations,
    fragmentCount: file.fragments.length };
}

function publicFile(file, offset = 0) {
  if (!file) return null;
  const start = Math.max(0, Math.min(offset, Math.max(0, file.text.length - 1)) - 80), end = Math.min(file.text.length, start + 600);
  const locations = file.locations.filter(row => Number.isInteger(row.offset) && Number.isInteger(row.end) && row.offset < end && row.end > start);
  return { name: file.name, folderId: file.folderId, fileId: file.fileId, fileSha256: file.fileSha256,
    version: file.version, materialRole: file.materialRole, parseStatus: file.parseStatus,
    textHash: file.textHash, fragmentHash: file.fragmentHash, textCharacters: file.textCharacters,
    fragments: file.fragmentCount, images: file.images, readable: !file.error, contentVerified: !file.remoteReference && !file.error,
    ...(file.error ? { error: file.error } : {}), warnings: file.warnings,
    snippet: { text: file.text.slice(start, end), start, end, total: file.text.length, truncated: start > 0 || end < file.text.length,
      locator: locations.map(row => row.locator || row.label || row.cell || row.sheet || row.page).filter(Boolean).join(' · ') || file.fragments.find(row => (row.sourceEnd ?? Infinity) > start)?.locator || file.name,
      locations: locations.slice(0, 12), locationsTotal: locations.length } };
}

function firstDifference(before, after) {
  let index = 0;
  while (index < before.length && index < after.length && before[index] === after[index]) index++;
  return index;
}

async function oldSources(root, oldJob) {
  const files = new Map(), warnings = [], bindings = [];
  const input = oldJob.input || {}, documents = documentsOf(input), linked = new Set(foldersOf(input).map(folder => folder.id));
  const source = await readSnapshot(root, 'inputs/source-texts.json'), notes = await readSnapshot(root, 'inputs/reading-notes.json');
  const index = await readSnapshot(root, 'inputs/evidence-index.json');
  bindings.push(source, notes, index);
  for (const snapshot of [source, notes, index]) if (snapshot.error) warnings.push(snapshot.error);
  if (source.sha256 && !Array.isArray(source.value)) warnings.push('旧原文记录结构不可读取');
  if (index.sha256 && !Array.isArray(index.value?.packets)) warnings.push('旧证据索引结构不可读取');
  const rows = Array.isArray(source.value) ? source.value.filter(row => row && typeof row === 'object' && typeof row.text === 'string') : [];
  if (Array.isArray(source.value) && rows.length !== source.value.length) warnings.push('旧原文记录包含不可读取的片段');
  const records = [];
  for (const binding of Array.isArray(index.value?.packets) ? index.value.packets : []) {
    if (!binding || typeof binding.path !== 'string') { warnings.push('旧证据包引用不可读取'); continue; }
    const packet = await readSnapshot(root, binding.path); bindings.push(packet);
    if (packet.error || packet.sha256 !== binding.sha256 || !Array.isArray(packet.value?.records)) {
      warnings.push(packet.error || `旧证据包校验失败：${binding.path}`);
      continue;
    }
    records.push(...packet.value.records);
  }
  if (index.value?.contentHash && fingerprint(records) !== index.value.contentHash) warnings.push('旧证据索引与实际证据包不一致');
  if (!rows.length) rows.push(...records.filter(row => row.kind === 'original_text'));
  const coverage = Array.isArray(notes.value?.coverage) ? notes.value.coverage : Array.isArray(oldJob.coverage) ? oldJob.coverage : [];
  for (const row of coverage.filter(row => row && typeof row === 'object')) {
    if (!row.folderId) continue;
    const name = row.relativePath || row.file;
    files.set(folderKey(row.folderId, name), fileRecord(folderKey(row.folderId, name), { ...row, relativePath: name, status: row.parseStatus || row.status }));
  }
  for (const document of documents) {
    if (linked.has(document.folderSource?.folderId)) continue;
    const key = documentKey(document);
    files.set(key, fileRecord(key, { ...document, fileSha256: document.sourceData ? hash(Buffer.from(document.sourceData, 'base64')) : hash(document.content || '') }, 'document'));
  }
  const keyFor = row => {
    if (row.folderId) {
      const match = [...files.values()].find(file => file.folderId === row.folderId &&
        (file.fileId && (file.fileId === row.fileId || row.sourceId?.startsWith(`${file.fileId}:`)) || normalPath(file.name) === normalPath(row.relativePath)));
      return match?.key || folderKey(row.folderId, row.relativePath || row.locator || row.source);
    }
    const document = documents.find(item => item.id && row.sourceId?.startsWith(`${item.id}:`)) || documents.find(item => item.name === row.relativePath);
    return document ? documentKey(document) : `legacy:${row.relativePath || row.source || row.locator}`;
  };
  for (const row of rows) {
    const key = keyFor(row), file = files.get(key) || fileRecord(key, { ...row, relativePath: row.relativePath || row.source || row.locator }, row.folderId ? 'folder' : 'legacy');
    file.fileSha256 ||= row.fileSha256; file.version ||= row.version;
    if (row.materialRole) file.materialRole = row.materialRole;
    file.fragments.push(row); files.set(key, file);
  }
  for (const image of oldJob.evidenceImages || []) for (const row of image.sources || []) {
    if (typeof row !== 'object') continue;
    const key = row.sourceId?.startsWith('asset:') ? row.sourceId : keyFor(row), file = files.get(key);
    if (file) {
      file.imageRefs.push({ locator: row.locator || image.name, sha256: image.sha256 });
      if (image.materialRole) file.materialRole = image.materialRole;
    }
  }
  for (const asset of (input.assets || []).filter(active).filter(item => ['import', 'canvas'].includes(item.origin) && !item.generatedByModelId)) {
    if (asset.origin === 'import' && !asset.parentId && !asset.layers?.length && linked.has(asset.folderSource?.folderId)) continue;
    const file = fileRecord(assetKey(asset), { ...asset, fileSha256: hash(asset.url || '') }, 'asset');
    file.imageRefs.push({ locator: asset.name, sha256: hash(asset.url || '') });
    files.set(file.key, file);
  }
  for (const file of files.values()) if (!file.fragments.length && !file.imageRefs.length && ['document', 'legacy'].includes(file.source)) {
    file.error ||= '旧解析正文/图片证据不可读取；未用新解析结果替代旧证据';
  }
  return { files: new Map([...files].map(([key, file]) => [key, describeFile(file)])), records, warnings,
    migrationFiles: [...new Set(rows.filter(row => sourceParseRecovery([row])).map(row => keyFor(row)))],
    bindings: bindings.map(({ path: name, sha256, error, missing }) => ({ path: name, sha256, error, missing })) };
}

async function currentSources(project, materials, signal) {
  const files = new Map(), warnings = [], failedFolders = new Set(), folderBindings = [];
  const folders = foldersOf(project), linked = new Set(folders.map(folder => folder.id));
  const roleFor = (folder, file) => [...(project.assets || []), ...documentsOf(project)].find(item => item.materialRole &&
    item.folderSource?.folderId === folder.id && normalPath(item.folderSource.path) === normalPath(file.relativePath))?.materialRole ||
    inferMaterialRole(file.relativePath) || (folder.category === '参考素材' ? 'reference' : 'unspecified');
  for (const folder of folders) {
    signal?.throwIfAborted();
    try {
      await materials.preflight(folder.id, project.id);
      // prepare changes derived parse caches only. Never call materials.analyze here.
      const manifest = await materials.prepare(folder.id);
      if (!manifest || !Array.isArray(manifest.files) || manifest.status !== 'ready') throw new Error('本地资料扫描/解析未完成');
      folderBindings.push(require('./material-version-binding.cjs').materialVersionBinding(manifest));
      warnings.push(...(manifest.warnings || []).map(message => `${folder.name || folder.id}: ${message}`));
      if (manifest.warnings?.length) failedFolders.add(folder.id);
      for (const item of manifest.files) {
        signal?.throwIfAborted();
        const key = folderKey(folder.id, item.relativePath), file = fileRecord(key, { ...item, folderId: folder.id, materialRole: roleFor(folder, item) });
        files.set(key, file);
        if (!['parsed', 'partial'].includes(item.status)) { file.error ||= item.reason || '文件未成功解析'; continue; }
        try {
          if (!Number.isSafeInteger(item.fragments) || item.fragments < 0) throw new Error('资料片段数无效');
          if (item.fragments === 0) throw new Error('未提取到可读取的正文或图片');
          for (let start = 0; start < item.fragments; start += 16) {
            signal?.throwIfAborted();
            const count = Math.min(16, item.fragments - start);
            const batch = await materials.fragments(folder.id, item.id, start, count, item.version);
            if (batch.length !== count) throw new Error('预览期间资料片段数量已变化');
            for (const fragment of batch) {
              if (fragment.version && fragment.version !== item.version || fragment.fileSha256 && fragment.fileSha256 !== item.sha256) throw new Error('预览期间资料版本已变化');
              if (fragment.kind === 'text') file.fragments.push({ ...fragment, materialRole: file.materialRole });
              else if (fragment.kind === 'image') file.imageRefs.push({ locator: fragment.locator, sha256: hash(fragment.image?.source || '') });
            }
          }
        } catch (error) { if (signal?.aborted) throw error; file.error = shortError(error); }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      failedFolders.add(folder.id); warnings.push(`${folder.name || folder.id}: ${shortError(error)}`);
    }
  }
  for (const document of documentsOf(project)) {
    if (linked.has(document.folderSource?.folderId)) continue;
    signal?.throwIfAborted();
    const key = documentKey(document), file = fileRecord(key, document, 'document'); files.set(key, file);
    try {
      let content = document.content || '', images = [], locations = [];
      if (document.sourceData) {
        const bytes = Buffer.from(document.sourceData, 'base64'); file.fileSha256 = hash(bytes); file.version = file.fileSha256;
        // Only local parsing. Office XML text/embedded media is sufficient for a migration diff;
        // visual rendering/observation is separately disclosed as pending analysis.
        const parsed = await parseMaterial(bytes, document.name, { renderOffice: false, fullText: true, ocrEnabled: false });
        content = parsed.content; images = parsed.images; locations = parsed.locations; file.warnings.push(...parsed.warnings);
      } else {
        file.fileSha256 = hash(content); file.version = file.fileSha256;
        if (!content.trim()) throw new Error('附件原文件和正文均不可读取');
      }
      for (let start = 0; start < content.length; start += 12000) file.fragments.push({ kind: 'text',
        text: content.slice(start, start + 12000), sourceStart: start, sourceEnd: Math.min(start + 12000, content.length),
        locator: `${document.name} 字符 ${start}`, locations: locations.filter(item => item.offset < start + 12000 && item.end > start) });
      file.imageRefs = images.map(image => ({ locator: image.name, sha256: hash(image.source || '') }));
      if (!content.trim() && !images.length && !['brandFontDocuments', 'brandLogoDocuments'].includes(document.inputGroup)) throw new Error('未提取到可读取的正文或图片');
      file.parseStatus = file.warnings.length ? 'partial' : 'parsed';
    } catch (error) {
      if (signal?.aborted) throw error;
      if (document.sourceData && ['brandFontDocuments', 'brandLogoDocuments'].includes(document.inputGroup)) {
        file.warnings.push('品牌原始资源已保留，未解析：' + shortError(error)); file.parseStatus = 'original_only';
      } else file.error = shortError(error);
    }
  }
  for (const asset of (project.assets || []).filter(active).filter(item => ['import', 'canvas'].includes(item.origin) && !item.generatedByModelId)) {
    if (asset.origin === 'import' && !asset.parentId && !asset.layers?.length && linked.has(asset.folderSource?.folderId)) continue;
    const file = fileRecord(assetKey(asset), { ...asset, fileSha256: hash(asset.url || '') }, 'asset');
    file.imageRefs.push({ locator: asset.name, sha256: hash(asset.url || '') });
    if (!asset.url) file.error = '产品/参考图片数据不可读取';
    else if (!asset.url.startsWith('data:image/')) { file.remoteReference = true; file.warnings.push('图片为远端引用：本预览未下载，实际内容需执行阶段读取核对'); }
    files.set(file.key, file);
  }
  return { files: new Map([...files].map(([key, file]) => [key, describeFile(file)])), warnings, failedFolders, folderBindings };
}

/** Read-only with respect to run inputs, controls, approvals, attempts and budgets. */
async function buildSourceRefreshPreview({ profile, runId, project, models = [], settings = {}, materials, oldJob, signal }) {
  signal?.throwIfAborted();
  const root = path.join(profile, 'skill-runs', id(runId));
  const diskJob = await readSnapshot(root, 'studio-job.json');
  const job = await hydrateInput(root, oldJob || diskJob.value);
  if (!job || job.projectId !== project?.id) throw Object.assign(new Error('资料刷新预览的项目不匹配或旧任务不可读取'), { code: 'SOURCE_REFRESH_PROJECT_MISMATCH' });
  const old = await oldSources(root, job), current = await currentSources(project, materials, signal);
  const state = await readSnapshot(root, 'control/workflow_state.json');
  if (state.error) old.warnings.push(state.error);
  const rows = [], keys = [...new Set([...old.files.keys(), ...current.files.keys()])].sort();
  for (const key of keys) {
    const before = old.files.get(key), after = current.files.get(key), unavailable = !after && before?.folderId && current.failedFolders.has(before.folderId);
    const reasons = [];
    if (!before) reasons.push('added');
    else if (!after) reasons.push(unavailable ? 'unreadable' : 'removed');
    else {
      if (before.fileSha256 !== after.fileSha256) reasons.push('original_changed');
      if (before.textHash !== after.textHash) reasons.push('text_changed');
      if (before.materialRole !== after.materialRole) reasons.push('role_changed');
      if (before.folderId && before.version !== after.version) reasons.push('parse_version_changed');
      if (old.migrationFiles.includes(key)) reasons.push('office_parser_migration');
      if (after.remoteReference) reasons.push('remote_content_unverified');
      if (before.error) reasons.push('old_evidence_unreadable');
      if (after.error) reasons.push('unreadable');
    }
    if (after?.error && !reasons.includes('unreadable')) reasons.push('unreadable');
    const status = reasons.includes('unreadable') ? 'unreadable' : !before ? 'added' : !after ? 'removed' : reasons.length ? 'changed' : 'reused';
    const offset = firstDifference(before?.text || '', after?.text || '');
    rows.push({ key, name: after?.name || before?.name, status, reasons, before: publicFile(before, offset), after: publicFile(after, offset) });
  }
  const projectFields = ['brandProfileId', 'brand', 'platform', 'language', 'requirements', 'brandRules', 'brandGuidance', 'competitorLinks', 'referenceLinks'];
  const projectChanges = projectFields.filter(key => fingerprint(job.input?.[key] ?? null) !== fingerprint(project[key] ?? null));
  const settingsChanged = fingerprint({ ...job.settings, ...settings }) !== fingerprint(job.settings || {});
  const modelsChanged = fingerprint(models) !== fingerprint(job.models || []);
  const observationKey = (items, config) => {
    const analysis = items.find(model => model.id === config?.analysisModelId);
    const vision = items.find(model => model.id === config?.visionModelId) || items.find(model => model.id === config?.analysisModelId && supportsModelTask(model, 'vision'));
    return materialObservationKey(analysis, vision);
  };
  const observationModelsChanged = fingerprint(observationKey(job.models || [], job.settings)) !== fingerprint(observationKey(models, { ...job.settings, ...settings }));
  const changed = rows.filter(row => row.status !== 'reused');
  const roles = new Set(changed.flatMap(row => [row.before?.materialRole, row.after?.materialRole]).filter(Boolean));
  const broad = projectChanges.length > 0 || old.warnings.length > 0 || [...roles].some(role => !['reference', 'training'].includes(role));
  const controlRoles = changed.length || projectChanges.length || old.warnings.length ? broad
    ? ['product_master', 'requirements', 'copy_master', 'research', 'aesthetics', 'directions', 'typography', 'plan', 'prompt_source', 'prompt_package']
    : ['research', 'aesthetics', 'directions', 'typography', 'plan', 'prompt_source', 'prompt_package'] : [];
  const currentModel = models.find(model => model.id === (settings.imageModelId || job.settings?.imageModelId));
  const oldModel = (job.models || []).find(model => model.id === job.settings?.imageModelId);
  const routeChanged = fingerprint(currentModel || null) !== fingerprint(oldModel || null) ||
    settings.generation_route !== undefined && settings.generation_route !== job.settings?.generation_route;
  const approvals = [...new Set([...(changed.length || projectChanges.length || old.warnings.length ? ['plan', 'production', 'source_export'] : []), ...(routeChanged || settingsChanged || old.migrationFiles.length ? ['options'] : [])])];
  const blockers = rows.filter(row => row.status === 'unreadable').map(row => row.name);
  if (current.failedFolders.size) blockers.push(...foldersOf(project).filter(folder => current.failedFolders.has(folder.id)).map(folder => folder.name || folder.id));
  if ((job.input?.brandProfileId || null) !== (project.brandProfileId || null)) blockers.push('当前任务品牌绑定固定，请为新品牌创建任务');
  const binding = { version: VERSION, parserVersion: OFFICE_TEXT_VERSION, runId, projectId: project.id, oldInput: fingerprint(job.input), oldEvidence: old.bindings,
    oldJob: fingerprint({ prompt: job.prompt, settings: job.settings, models: job.models, evidencePackage: job.evidencePackage, evidenceImages: job.evidenceImages, optionsSource: job.optionsSource, inputRef: job.inputRef }),
    controlState: state.sha256 || state.error, nextInput: fingerprint(project), nextModels: fingerprint(models), nextSettings: fingerprint(settings),
    nextFiles: [...current.files.values()].map(file => ({ key: file.key, sha256: file.fileSha256, version: file.version, textHash: file.textHash,
      fragmentHash: file.fragmentHash, imageHash: fingerprint(file.imageRefs), error: file.error, warnings: file.warnings })).sort((a, b) => a.key.localeCompare(b.key)),
    nextFolders: current.folderBindings.sort((a, b) => a.folderId.localeCompare(b.folderId)),
    failedFolders: [...current.failedFolders].sort(), warnings: current.warnings };
  return { schemaVersion: VERSION, runId, projectId: project.id, version: fingerprint(binding), canConfirm: !blockers.length,
    createdAt: new Date().toISOString(), files: rows,
    summary: Object.fromEntries(['changed', 'reused', 'added', 'removed', 'unreadable'].map(status => [status, rows.filter(row => row.status === status).length])),
    migration: { required: old.migrationFiles.length > 0, files: old.migrationFiles, parser: OFFICE_TEXT_VERSION,
      description: old.migrationFiles.length ? '同一 Office 原文件将使用当前解析器生成新证据版本；旧笔记、图像和尝试记录保留。' : '' },
    changes: { projectFields: projectChanges, settings: settingsChanged, models: modelsChanged, observationModels: observationModelsChanged, route: routeChanged },
    affected: { controls: controlRoles, approvals, scope: 'requires_revalidation',
      currentApprovedAssetIds: state.value?.approvals?.production?.asset_ids || state.value?.approvals?.plan?.asset_ids || [],
      explanation: '此处是待重新验证的依赖范围，并未修改或失效任何审批；实际控制差异由 Max 绑定器确定。',
      retained: ['existing_images', 'attempt_history', 'generation_budget', 'source_operation_budget', 'unrelated_valid_results'] },
    additionalAnalysis: { required: !!(changed.length || projectChanges.length || old.warnings.length || observationModelsChanged || job.optionsSource),
      candidateFiles: observationModelsChanged || old.warnings.length ? rows.filter(row => row.after).map(row => row.key) : changed.filter(row => row.status !== 'removed').map(row => row.key),
      removedSources: rows.filter(row => row.status === 'removed').map(row => row.key),
      controlRevalidationMayCallModel: !!job.optionsSource,
      exactCalls: null, exactCost: null,
      explanation: `预览仅做本地解析，不调用模型。${observationModelsChanged ? '资料分析模型配置改变，已读文件也可能需要新的观察。' : ''}${job.optionsSource ? '制作选项已确认，执行刷新还会重新校验产品、要求和准确文案控制。' : ''}变化片段可能补读；最终调用次数和费用尚未知。` },
    warnings: [...old.warnings, ...current.warnings], baselineReadable: old.warnings.length === 0,
    blockers, effects: ['derived_local_parse_cache_only'], binding };
}

function validateSourceRefreshPreview(current, expectedVersion) {
  if (!current || current.schemaVersion !== VERSION || typeof expectedVersion !== 'string' || expectedVersion !== current.version || fingerprint(current.binding) !== current.version)
    throw Object.assign(new Error('资料刷新预览已过期，请重新查看最新差异后确认'), { category: 'validation', code: 'SOURCE_REFRESH_PREVIEW_STALE' });
  if (!current.canConfirm) throw Object.assign(new Error('资料仍有不可读取项，未更新任务：' + current.blockers.join('、')), { category: 'parse', code: 'SOURCE_REFRESH_PREVIEW_BLOCKED' });
  return current;
}

module.exports = { buildSourceRefreshPreview, preview: buildSourceRefreshPreview, validateSourceRefreshPreview, VERSION };
