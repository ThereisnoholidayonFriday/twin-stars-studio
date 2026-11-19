const path = require('node:path');
const { atomic, read, hash, id } = require('./service-storage.cjs');
const { fileSizeLimit } = require('./material-limits.cjs');
const { createSourceObserver, SOURCE_PROTOCOL } = require('./source-observer.cjs');
const { buildVisualCoverage, COVERAGE_VERSION } = require('./upload-visual-coverage.cjs');
const { createUploadVisionCoordination } = require('./upload-vision-coordination.cjs');
const owners = new Map();
function coverageDigest(record) { return hash([record.sourceVersion, record.coverageVersion, record.scope, record.totalPages || null, record.totalExtracted, record.units.map(({ id, locator, page, imageHash }) => ({ id, locator, page, imageHash }))]); }
function settled(record) {
  const units = record.units || [];
  const ready = units.filter(unit => unit.status === 'ready' && unit.observation?.trim() && unit.digest === hash(unit.observation));
  const coverageComplete = !!record.manifestComplete && units.length > 0 && ready.length === units.length;
  return { ...record, status: coverageComplete ? 'ready' : 'partial', activeUnitId: null, readCount: ready.length, coverageComplete, observation: ready.map(unit => units.length === 1 ? unit.observation : `[${unit.locator}]\n${unit.observation}`).join('\n\n'), updatedAt: new Date().toISOString() };
}
/** Trusted backend budget service must reserve provider/account/project upper bounds.
 * Renderer confirmation is NOT a money reservation. Production has no gate and stays blocked.
 * Project membership is an IndexedDB snapshot, not authoritative against a malicious renderer. */
function createUploadVision({ profile, models, settings, authorizeBudget, parse = require('./local-materials.cjs').parseMaterial, store = { read, atomic }, coordination = createUploadVisionCoordination(profile) }) {
  async function observe(input) {
    const projectId = id(input.project?.id), documentId = id(input.documentId);
    if (!/^[a-f0-9]{64}$/.test(input.version || '')) throw new Error('原件版本已变化，请重新检查当前资料');
    const file = path.join(profile, 'upload-vision', hash([projectId, documentId]) + '.json');
    if (owners.has(file)) return owners.get(file).then(() => observe(input));
    const work = coordination.withClaim({ projectId, documentId, sourceVersion: input.version }, coordinator => run(input, projectId, documentId, file, coordinator));
    owners.set(file, work);
    try { return await work; } finally { if (owners.get(file) === work) owners.delete(file); }
  }
  async function recoverReceipt(record) {
    if (!record || !['requesting', 'unknown'].includes(record.status) || !/^[a-f0-9]{64}$/.test(record.sourceTextKey || '')) return null;
    const receipt = await store.read(path.join(profile, 'skill-runs', id(record.ownerRunId), 'checkpoints', record.sourceTextKey + '.json'));
    if (!receipt?.complete || receipt.sourceTextKey !== record.sourceTextKey || receipt.runId !== record.ownerRunId || typeof receipt.text !== 'string' || !receipt.text.trim() || receipt.digest !== hash(receipt.text)) return null;
    if (record.units) {
      if (!record.units.some(unit => unit.id === record.activeUnitId)) return null;
      return settled({ ...record, requestId: receipt.requestId, units: record.units.map(unit => unit.id === record.activeUnitId ? { ...unit, status: 'ready', observation: receipt.text, digest: receipt.digest } : unit) });
    }
    return { ...record, status: 'ready', observation: receipt.text, digest: receipt.digest, readCount: 1, requestId: receipt.requestId };
  }
  async function run(input, projectId, documentId, file, coordinator) {
    if (typeof input.name !== 'string' || /[\\/\x00]/.test(input.name)) throw new Error('无效资料名称');
    const max = fileSizeLimit(input.name);
    if (typeof input.sourceData !== 'string' || input.sourceData.length > Math.ceil(max / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.sourceData)) throw new Error('资料内容无效或过大');
    const bytes = Buffer.from(input.sourceData, 'base64');
    if (!bytes.length || bytes.length > max || hash(bytes) !== input.version) throw new Error('原件版本已变化，请重新检查当前资料');
    const base = { projectId, documentId, sourceVersion: input.version, scope: 'original-image', imageCount: 0, readCount: 0, warnings: [], updatedAt: new Date().toISOString() };
    const result = (status, warning, extra = {}) => ({ ...base, status, warnings: warning ? [warning] : [], ...extra });
    let prior = await store.read(file), shared = await coordinator.readSourceState();
    if (prior && (prior.projectId !== projectId || prior.documentId !== documentId)) throw new Error('视觉缓存项目或文档身份不匹配，未读取或重发');
    if (shared && ['requesting', 'unknown'].includes(shared.status)) {
      const recovered = await recoverReceipt(shared);
      if (recovered) {
        await coordinator.writeSourceState({ ...recovered, documentStatus: recovered.status, status: 'ready' });
        if (shared.documentId === documentId && prior?.sourceTextKey === shared.sourceTextKey) { prior = recovered; await store.atomic(file, prior); }
      } else return { ...result('unknown', '同项目同原件已有未决视觉请求；重新导入、更换模型或丢失文档记录不能授权重复调用。'), ...(shared.documentId === documentId ? { ...shared, units: shared.units?.map(unit => unit.id === shared.activeUnitId && unit.status !== 'ready' ? { ...unit, status: 'unknown' } : unit) } : { ownerRunId: shared.ownerRunId, requestId: shared.requestId }), status: 'unknown' };
    }
    if (prior && ['requesting', 'unknown'].includes(prior.status)) {
      const recovered = await recoverReceipt(prior);
      if (recovered) { prior = recovered; await store.atomic(file, prior); if (prior.sourceVersion === input.version) await coordinator.writeSourceState({ ...prior, documentStatus: prior.status, status: 'ready' }); }
      else return { ...result('unknown', '原视觉请求可能已计费，须核对原请求；不会继续后续单元或重发。'), ...(prior.sourceVersion === input.version ? prior : {}), status: 'unknown', sourceVersion: input.version, pendingSourceVersion: prior.sourceVersion };
    }
    const configured = input.project?.coordinator?.visionModelId || (await settings()).visionModelId;
    const model = input.models?.find(value => value.id === configured);
    if (!configured || input.modelId !== configured || !Array.isArray(input.project?.participantModelIds) || !input.project.participantModelIds.includes(configured) || !model?.capabilities?.includes('vision') || model.status === 'demo') return result('needs-model', '视觉模型必须明确配置并属于当前项目成员；缺失成员名单不会回退到其他供应商。');
    const modelKey = hash([model.id, model.baseUrl, model.modelId, model.protocol, model.chatPath || '']);
    const modelInfo = { modelId: model.id, modelName: model.name || model.modelId };
    if (prior?.status === 'ready' && prior.sourceVersion === input.version && prior.modelKey === modelKey && !prior.units) {
      if (typeof prior.observation !== 'string' || prior.digest !== hash(prior.observation)) throw new Error('视觉记录校验失败，未重发');
      return { ...prior, cached: true };
    }
    if (prior && ['ready', 'partial'].includes(prior.status) && prior.sourceVersion === input.version && prior.modelKey === modelKey && prior.coverageVersion === COVERAGE_VERSION && prior.units?.length && prior.units.every(unit => unit.status === 'ready')) {
      if (prior.coverageHash !== coverageDigest(prior) || prior.units.some(unit => !unit.observation?.trim() || unit.digest !== hash(unit.observation))) throw new Error('视觉单元记录校验失败，未重新调用模型');
      return { ...prior, cached: true };
    }
    if (input.confirmed !== true) return result('budget-unverified', '尚未确认将当前资料的视觉单元发送给所选模型。', modelInfo);
    let coverage;
    try { coverage = await buildVisualCoverage(bytes, input.name, parse); } catch { return result('failed', '资料无法安全渲染或提取；原件保留且未发送视觉请求。', modelInfo); }
    if (coverage.unsupported) return result('unsupported', coverage.unsupported, { ...modelInfo, totalPages: coverage.totalPages });
    const { images, units, ...manifest } = coverage;
    if (!units.length) return result('unsupported', '没有可用视觉单元；文字或OCR结果不代表已看过页面。', { ...modelInfo, ...manifest });
    const same = prior?.sourceVersion === input.version && prior.modelKey === modelKey && prior.coverageHash === manifest.coverageHash;
    const currentUnits = units.map(unit => {
      const saved = same && prior.units?.find(old => old.id === unit.id && old.imageHash === unit.imageHash);
      if (saved?.status === 'ready') { if (!saved.observation?.trim() || saved.digest !== hash(saved.observation)) throw new Error('视觉单元记录校验失败，未重新调用模型'); return { ...unit, status: 'ready', observation: saved.observation, digest: saved.digest }; }
      return unit;
    });
    const ownerRunId = 'material-vision-' + hash(projectId).slice(0, 32);
    let state = settled({ ...base, ...modelInfo, ...manifest, observationProtocol: SOURCE_PROTOCOL, units: currentUnits, imageCount: units.length, modelKey, ownerRunId, warnings: [...manifest.warnings, '已保存单元仅代表其标注范围；文字/OCR不是视觉观察，内嵌图不等于文档整页。'] });
    const index = state.units.findIndex(unit => unit.status !== 'ready');
    if (index < 0) return { ...state, cached: true };
    const budget = await authorizeBudget?.({ projectId, documentId, sourceVersion: input.version, model, modelKey, ownerRunId, maximumImages: 1, maximumCalls: 1, unitId: state.units[index].id, coverageHash: state.coverageHash });
    if (!budget?.allowed || !budget.reservationId || budget.ownerRunId !== ownerRunId) return { ...state, status: 'budget-unverified', warnings: [...state.warnings, budget?.reason || '尚无可信费用上界与剩余额度预留；未发送当前视觉单元。'] };
    state = { ...state, status: 'requesting', reservationId: budget.reservationId, activeUnitId: state.units[index].id, sourceTextKey: undefined };
    await coordinator.writeSourceState(state); await store.atomic(file, state);
    try {
      const observer = createSourceObserver({ vision: model, ask: async (config, prompt, imageSources) => {
        const scopedPrompt = prompt + '\n来源隔离标识：' + hash([projectId, input.version, state.activeUnitId]);
        state.sourceTextKey = hash([SOURCE_PROTOCOL, config.id, config.baseUrl, config.modelId, config.protocol, config.chatPath || '', scopedPrompt, imageSources.map(hash)]);
        await coordinator.writeSourceState(state); await store.atomic(file, state);
        return models.sourceText(config, scopedPrompt, imageSources, undefined, undefined, { runId: ownerRunId, projectId, singleAttempt: true });
      } });
      const observed = await observer({ kind: 'image', locator: `${state.scope} ${index + 1} / ${input.version}`, image: { source: images[index].source } });
      if (typeof observed.observation !== 'string' || !observed.observation.trim()) throw new Error('视觉模型未返回可保存观察');
      state.units[index] = { ...state.units[index], status: 'ready', observation: observed.observation, digest: hash(observed.observation) };
      const complete = settled(state); if (complete.units.length === 1) complete.digest = hash(complete.observation);
      await store.atomic(file, complete); await coordinator.writeSourceState({ ...complete, documentStatus: complete.status, status: 'ready' });
      return complete;
    } catch (error) {
      const uncertain = { ...state, status: 'unknown', requestId: error.requestId || error.metadata?.requestId, units: state.units.map(unit => unit.id === state.activeUnitId && unit.status !== 'ready' ? { ...unit, status: 'unknown' } : unit), warnings: [...state.warnings, '当前单元请求或保存结果未确认；已完成单元保留，未自动继续或重发。'], updatedAt: new Date().toISOString() };
      await store.atomic(file, uncertain); await coordinator.writeSourceState(uncertain);
      return uncertain;
    }
  }
  return { observe };
}
module.exports = { createUploadVision };
