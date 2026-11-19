const path = require('node:path');
const { read, atomic, hash, id } = require('./service-storage.cjs');
const { unknownResult } = require('./run-failure.cjs');
const { SOURCE_PROTOCOL } = require('./source-observer.cjs');
const { COVERAGE_VERSION } = require('./upload-visual-coverage.cjs');
const { createUploadVisionCoordination } = require('./upload-vision-coordination.cjs');
const invalid = () => Object.assign(new Error('已保存视觉观察的来源或完整性校验失败，未重新调用模型。'), { category: 'storage', code: 'UPLOAD_VISION_CACHE_INVALID' });
const modelKey = model => hash([model.id, model.baseUrl, model.modelId, model.protocol, model.chatPath || '']);
const coverageHash = record => hash([record.sourceVersion, record.coverageVersion, record.scope, record.totalPages || null, record.totalExtracted, record.units.map(({ id, locator, page, imageHash }) => ({ id, locator, page, imageHash }))]);
const pending = record => record && ['requesting', 'unknown'].includes(record.status);
function unknown(record) { return Object.assign(new Error('该原件仍有可能已计费的视觉请求，已完成单元可复用，缺失单元须核对原请求；未以Max任务重发。'), { category: 'request_unknown', code: 'TEXT_RESULT_UNKNOWN', requestId: record.requestId, ownerRunId: record.ownerRunId, ownerProjectId: record.projectId, sourceTextKey: record.sourceTextKey, metadata: { ownerRunId: record.ownerRunId, ownerProjectId: record.projectId, sourceTextKey: record.sourceTextKey } }); }
function inspect(record, source, args, sourceVersion) {
  const { projectId, documentId, model, imageSource, locator } = args;
  if (record && (record.projectId !== projectId || record.documentId !== documentId)) throw invalid();
  const unresolved = pending(record) ? record : pending(source) ? source : null;
  if (!record || record.sourceVersion !== sourceVersion || record.modelKey !== modelKey(model)) return { unresolved };
  if (!Array.isArray(record.units) || record.coverageVersion !== COVERAGE_VERSION || record.observationProtocol !== SOURCE_PROTOCOL) return { unresolved };
  if (!record.units.length || record.units.length > 12 || record.coverageHash !== coverageHash(record)) throw invalid();
  for (const unit of record.units) if (unit.status === 'ready' && (typeof unit.observation !== 'string' || !unit.observation.trim() || unit.digest !== hash(unit.observation))) throw invalid();
  const unit = record.units.find(value => value.imageHash === hash(imageSource) && value.locator === locator);
  if (unit?.status === 'ready') return { hit: { observation: unit.observation, provenance: { projectId, documentId, sourceVersion, coverageVersion: record.coverageVersion, observationProtocol: record.observationProtocol, coverageHash: record.coverageHash, unitId: unit.id, imageHash: unit.imageHash, locator: unit.locator, page: unit.page, scope: record.scope, representation: 'rendered-preview', modelKey: record.modelKey, modelId: record.modelId }, warnings: record.warnings || [] } };
  return { unresolved };
}
async function withLookup(profile, args, work) {
  const { projectId, documentId, bytes, model, imageSource, locator } = args;
  id(projectId); id(documentId);
  if (!model || !Buffer.isBuffer(bytes) || !bytes.length || typeof imageSource !== 'string' || typeof locator !== 'string') throw invalid();
  const sourceVersion = hash(bytes);
  return createUploadVisionCoordination(profile).withClaim({ projectId, documentId, sourceVersion }, async coordinator => {
    const record = await read(path.join(profile, 'upload-vision', hash([projectId, documentId]) + '.json'));
    let source = await coordinator.readSourceState();
    return work({ record, source, sourceVersion, coordinator });
  });
}
/** Pure cache query; never trusts renderer ready fields or calls a model. */
async function verifiedUploadObservation(profile, args) {
  if (!args.documentId || !args.model) return null;
  return withLookup(profile, args, async ({ record, source, sourceVersion }) => {
    const { hit, unresolved } = inspect(record, source, args, sourceVersion);
    if (hit) return hit; if (unresolved) throw unknown(unresolved); return null;
  });
}
/** Hold the same cross-process claim through a real Max fallback. The callback
 * must invoke onCheckpoint with the actual post-learning checkpoint before dispatch. */
async function withVerifiedUploadObservation(profile, args, onMiss) {
  id(args.ownerRunId);
  return withLookup(profile, args, async ({ record, source, sourceVersion, coordinator }) => {
    const found = inspect(record, source, args, sourceVersion);
    if (found.hit) return found.hit;
    const checkpointFile = key => path.join(profile, 'skill-runs', id(source.ownerRunId), 'checkpoints', key + '.json');
    // Settle only an actual persisted complete Max receipt, before changing context.
    if (source && source.requestKind === 'max-attachment' && /^[a-f0-9]{64}$/.test(source.maxCheckpointKey || '')) {
      let receipt = await read(checkpointFile(source.maxCheckpointKey));
      if (receipt?.requestId && ['requesting', 'unknown'].includes(receipt.requestState)) {
        const durable = await read(path.join(profile, 'skill-runs', id(source.ownerRunId), 'text-results', id(receipt.requestId) + '.json'));
        if (durable?.requestId === receipt.requestId && durable.complete === true && typeof durable.text === 'string' && durable.text.trim()) {
          receipt = { ...receipt, complete: true, requestState: 'completed', text: durable.text };
          await atomic(checkpointFile(source.maxCheckpointKey), receipt);
        }
      }
      if (receipt?.requestState === 'completed' && typeof receipt.text === 'string' && receipt.text.trim()) {
        source = await coordinator.writeSourceState({ ...source, status: 'ready', requestId: receipt.requestId, settledBy: 'max-completed-checkpoint' });
        if (source.ownerRunId === args.ownerRunId && source.documentId === args.documentId && source.modelKey === modelKey(args.model) && source.imageHash === hash(args.imageSource) && source.locator === args.locator) return { freshNote: receipt.text, recoveredCheckpoint: { ownerRunId: source.ownerRunId, key: source.maxCheckpointKey, priorContext: true } };
      }
    }
    const unresolved = pending(record) ? record : pending(source) ? source : null;
    const sameOwnerPending = !!unresolved && unresolved === source && source.requestKind === 'max-attachment' && source.ownerRunId === args.ownerRunId && source.documentId === args.documentId && source.modelKey === modelKey(args.model) && source.imageHash === hash(args.imageSource) && source.locator === args.locator;
    if (unresolved && !sameOwnerPending) throw unknown(unresolved);
    if (sameOwnerPending && !/^[a-f0-9]{64}$/.test(source.maxCheckpointKey || '')) throw unknown(source);
    let state, checked = false;
    const onCheckpoint = async ({ key, checkpoint }) => {
      if (checked || !/^[a-f0-9]{64}$/.test(key || '')) throw invalid();
      checked = true;
      if (sameOwnerPending && (source.maxCheckpointKey !== key || !checkpoint || !(checkpoint.complete === true || ['requesting', 'unknown', 'retry_authorized'].includes(checkpoint.requestState)))) throw unknown(source);
      // A complete cache hit is not a new request. Do not create pending state.
      if (checkpoint?.complete === true && typeof checkpoint.text === 'string' && checkpoint.text.trim()) return;
      state = { projectId: args.projectId, documentId: args.documentId, sourceVersion, status: 'requesting', requestKind: 'max-attachment', ownerRunId: args.ownerRunId, modelKey: modelKey(args.model), imageHash: hash(args.imageSource), locator: args.locator, maxCheckpointKey: key, ...(checkpoint && ['requesting','unknown'].includes(checkpoint.requestState) ? { requestId: checkpoint.requestId } : {}) };
      await coordinator.writeSourceState(state);
    };
    try {
      const freshNote = await onMiss(onCheckpoint);
      if (!checked || typeof freshNote !== 'string' || !freshNote.trim()) throw invalid();
      if (state) {
        const receipt = await read(path.join(profile, 'skill-runs', id(state.ownerRunId), 'checkpoints', state.maxCheckpointKey + '.json'));
        if (receipt?.requestState !== 'completed' || typeof receipt.text !== 'string' || !receipt.text.trim() || receipt.text !== freshNote) throw unknown(state);
        await coordinator.writeSourceState({ ...state, status: 'ready', requestId: receipt.requestId, settledBy: 'max-completed-checkpoint' });
      }
      return { freshNote };
    } catch (error) {
      if (state) {
        const receipt = await read(path.join(profile, 'skill-runs', id(state.ownerRunId), 'checkpoints', state.maxCheckpointKey + '.json')).catch(() => null);
        const definiteFailure = !unknownResult(error) && error.category !== 'storage' && !/pause|cancel|abort/i.test(error.message || '') && receipt?.requestState === 'failed' && (['configuration','authorization','validation','response','content'].includes(error.category) || [400,401,403,404,422].includes(error.httpStatus));
        await coordinator.writeSourceState({ ...state, status: definiteFailure ? 'ready' : 'unknown', requestId: receipt?.requestId || error.requestId || state.requestId, outcome: definiteFailure ? 'known-failure' : 'unknown' });
      }
      throw error;
    }
  });
}
module.exports = { verifiedUploadObservation, withVerifiedUploadObservation };
