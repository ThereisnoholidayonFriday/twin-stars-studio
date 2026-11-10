const { supportsModelTask } = require('../server/modelCapabilities.mjs');
const roles = { analysisModelId: '推理与策划', visionModelId: '产品与资料识别', imageModelId: '图片生成与修正', reviewModelId: '独立终检' };
function usable(model, role) {
  if (!model || model.status === 'demo' || !model.baseUrl?.trim() || !model.modelId?.trim()) return false;
  if (role === 'imageModelId') return supportsModelTask(model, 'generate') && supportsModelTask(model, 'edit');
  return supportsModelTask(model, role === 'analysisModelId' ? 'chat' : 'vision');
}
function assignCoordinator(project, models, defaults = {}) {
  const ids = project.participantModelIds ?? [project.activeChatModelId, project.generationModelId, ...(project.nodes || []).map(n => n.data?.modelId)].filter(Boolean);
  const members = models.filter(model => ids.includes(model.id));
  const settings = { ...defaults };
  for (const [role, label] of Object.entries(roles)) {
    const explicit = project.coordinator?.[role];
    const preferred = role === 'imageModelId' ? project.generationModelId : project.activeChatModelId;
    const selected = explicit ? members.find(model => model.id === explicit && usable(model, role)) : members.find(model => model.id === preferred && usable(model, role)) || members.find(model => usable(model, role));
    if (!selected) throw new Error(`项目缺少${label}成员${explicit ? '（已指定成员不可用）' : ''}，请在项目成员中添加或调整。`);
    settings[role] = selected.id;
  }
  return { models: members, settings };
}
function coordinatorOverview(job, snapshot) {
  const scope = snapshot.state.approvals?.production?.asset_ids || [];
  const reviewed = scope.filter(aid => {
    const attempt = snapshot.state.attempts.find(a => a.attempt_id === snapshot.state.selected_candidates[aid]);
    const review = snapshot.state.reviews[aid];
    return attempt && review?.passed && !review.stale && review.attempt_id === attempt.attempt_id && review.image?.sha256 === attempt.image?.sha256 && review.reviewer_id !== attempt.producer_id;
  });
  return {
    goal: job.prompt,
    roles: Object.entries(roles).map(([key, label]) => {
      const model = job.models.find(m => m.id === (job.settings[key] || (key === 'reviewModelId' ? job.settings.visionModelId : '')));
      return { key, label, modelId: model?.id, name: model?.name || model?.modelId || '未配置' };
    }),
    resourceCount: (job.input.linkedFolders?.length || (job.input.linkedFolder ? 1 : 0)) + (job.input.documents?.filter(d => !d.deletedAt && !d.archivedAt).length || 0),
    productReferences: job.evidenceImages?.length || 0,
    requirements: snapshot.controls.requirements?.requirements?.length || 0,
    exactCopies: snapshot.controls.copy_master?.entries?.length || 0,
    selectedAssets: scope.length,
    reviewedAssets: reviewed.length,
    setReviewPassed: snapshot.state.set_reviews?.production?.passed === true && !snapshot.state.set_reviews?.production?.stale,
  };
}
module.exports = { assignCoordinator, coordinatorOverview, usable };
