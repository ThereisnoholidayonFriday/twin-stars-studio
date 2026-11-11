const fs = require('node:fs/promises');
const path = require('node:path');
const { read, hash, id, within } = require('./service-storage.cjs');
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
function createLearningRuntime(profile, learning, controller) {
  async function load(runId) {
    if (!runId) return null;
    const job = await read(path.join(profile, 'skill-runs', id(runId), 'studio-job.json'));
    if (!job?.learning) return null;
    const rules = learning.context({ binding: job.learning });
    if (rules.runId !== runId || rules.projectId !== job.projectId) throw new Error('规则快照不属于当前任务');
    return job;
  }
  async function evidence(job) {
    const root = controller.root(job.id);
    const index = await read(path.join(root, 'inputs/evidence-index.json'));
    if (!index || index.contentHash !== job.evidencePackage?.contentHash) throw new Error('当前资料依据缺失，请重新读取资料');
    const records = [];
    for (const binding of index.packets) {
      const bytes = await fs.readFile(within(root, binding.path));
      if (hash(bytes) !== binding.sha256) throw new Error('资料证据版本已改变');
      records.push(...JSON.parse(bytes).records);
    }
    if (hash(JSON.stringify(canonical(records))) !== index.contentHash) throw new Error('资料证据索引校验失败');
    return records;
  }
  async function authorizeDispatch(payload, trace = {}) {
    const job = await load(trace.runId); if (!job) return;
    const flight = require('./generation-flights.cjs').findFlight(job, trace);
    if (!flight || flight.callId !== trace.callId || flight.attemptId !== trace.attemptId) throw new Error('请求与当前任务记录不匹配');
    const dispatch = await read(within(controller.root(job.id), flight.dispatch?.path || 'missing-dispatch'));
    if (!dispatch || dispatch.callId !== trace.callId) throw new Error('缺少实际请求记录');
    const images = payload.images || (payload.image ? [payload.image] : []);
    const hashes = images.map(value => {
      if (typeof value !== 'string' || !/^data:image\/[a-z0-9+.-]+;base64,/i.test(value)) throw new Error('规则检查需要实际参考图片字节');
      return hash(Buffer.from(value.slice(value.indexOf(',') + 1), 'base64'));
    });
    if (hash(payload.prompt) !== dispatch.actualPromptSha256 || JSON.stringify(hashes) !== JSON.stringify(dispatch.referenceImageHashes)) throw new Error('实际提示词或参考图与已登记版本不一致');
    const [width, height] = payload.size ? payload.size.split('x').map(Number) : [payload.width, payload.height];
    if (width !== dispatch.width || height !== dispatch.height) throw new Error('实际请求尺寸与已登记规格不一致');
    const control = await controller.snapshot(job.id);
    const approved = control.controls.plan?.assets.find(asset => asset.asset_id === flight.assetId);
    return learning.assert({ binding: job.learning, assetId: flight.assetId, stage: 'dispatch', operation: dispatch.repairTarget ? 'edit' : 'generate', approvedSize: approved && { width: approved.width, height: approved.height }, size: { width, height }, prompt: payload.prompt, referenceCount: images.length, evidence: await evidence(job) });
  }
  async function authorizeDelivery(runId, assetIds, unreviewed = false) {
    const job = await load(runId); if (!job) return;
    const snapshot = await controller.snapshot(runId);
    const ids = assetIds || snapshot.state.approvals.production?.asset_ids || [];
    const assets = [];
    for (const aid of ids) {
      const attempt = snapshot.state.attempts.find(row => row.attempt_id === snapshot.state.selected_candidates[aid]);
      if (!attempt?.image) throw new Error('待交付图片缺失：' + aid);
      const dispatch = await read(path.join(controller.root(runId), 'dispatch', id(attempt.attempt_id) + '.json'));
      const approved = snapshot.controls.plan.assets.find(asset => asset.asset_id === aid);
      const bytes = await fs.readFile(within(controller.root(runId), attempt.image.path));
      if (hash(bytes) !== attempt.image.sha256) throw new Error('交付图片已变化');
      const size = await require('sharp')(bytes).metadata();
      assets.push({ assetId: aid, imageHash: attempt.image.sha256, operation: dispatch?.repairTarget ? 'edit' : 'generate', approvedSize: { width: approved.width, height: approved.height }, actualSize: { width: size.width, height: size.height } });
    }
    if (unreviewed && !snapshot.controls.policy.workflow_overrides?.skip?.includes('final_review')) throw new Error('没有跳过审核的用户授权');
    return learning.delivery({ binding: job.learning, assets, unreviewed });
  }
  return { authorizeDispatch, authorizeDelivery };
}
module.exports = { createLearningRuntime };
