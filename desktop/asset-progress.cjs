const { hash } = require('./service-storage.cjs');
// A read-only projection. The pinned V6 controller remains the budget authority.
function assetProgress(snapshot, job = {}) {
  const { state, controls } = snapshot, plan = controls.plan?.assets || [];
  const approval = state.approvals?.production?.valid ? state.approvals.production : state.approvals?.plan;
  const scope = new Set(approval?.valid ? approval.asset_ids : []);
  const logicalScope = new Set(plan.filter(a => scope.has(a.asset_id)).map(a => a.logical_asset_id));
  const attempts = state.attempts || [];
  const totalUsed = attempts.filter(a => logicalScope.has(a.logical_asset_id)).length;
  const limit = controls.policy?.commercial_workflow?.version === 1
    ? ({ S: 4, A: 3, B: 2, C: 2 }[controls.policy.commercial_workflow.grade] || 2) : 2;
  return plan.map(asset => {
    const history = attempts.filter(a => a.logical_asset_id === asset.logical_asset_id);
    const current = attempts.find(a => a.attempt_id === state.selected_candidates?.[asset.asset_id]);
    const review = state.reviews?.[asset.asset_id];
    const fresh = !!current?.image && !!review && !review.stale && review.attempt_id === current.attempt_id && review.image?.sha256 === current.image.sha256;
    const ceiling = Math.max(limit, state.budget_extensions?.[asset.logical_asset_id]?.ceiling || 0);
    const remaining = scope.has(asset.asset_id) ? Math.max(0, Math.min(ceiling - history.length, approval.max_total_attempts - totalUsed)) : 0;
    const pending = history.some(a => a.status === 'reserved');
    const passed = fresh && review.passed === true;
    const reviewed = passed && review.reviewer_id !== current.producer_id;
    const needsGeneration = !current || job.regenerate?.includes(asset.asset_id) || fresh && !review.passed;
    const extension = state.budget_extensions?.[asset.logical_asset_id];
    const needsProbe = !!state.approvals?.production?.valid && scope.has(asset.asset_id) && !job.observedSizes?.[asset.output_contract_id] && extension?.pilot_asset_id !== asset.asset_id;
    const probeVersion = needsProbe ? hash([approval.scope_hash, asset, history.length, ceiling, extension || null]) : null;
    const status = pending ? 'in_flight' : needsGeneration && remaining === 0 && scope.has(asset.asset_id) ? 'budget_exhausted'
      : needsProbe && needsGeneration ? 'needs_probe'
      : job.regenerate?.includes(asset.asset_id) ? 'revision_pending' : reviewed ? 'passed' : passed ? 'sample_passed'
      : fresh ? 'needs_repair' : current ? 'awaiting_review' : scope.has(asset.asset_id) ? 'pending' : approval?.valid ? 'not_selected' : 'awaiting_approval';
    const prompt = controls.prompt_package?.assets?.find(row => row.asset_id === asset.asset_id);
    return {
      assetId: asset.asset_id, logicalAssetId: asset.logical_asset_id, directionId: asset.direction_id,
      purpose: asset.purpose, width: asset.width, height: asset.height, format: asset.format,
      sample: ['hero', 'integrated_preview'].includes(asset.sample_role), deliverable: asset.deliverable !== false && asset.sample_role !== 'integrated_preview',
      inScope: scope.has(asset.asset_id), status, used: history.length, ceiling, remaining, needsProbe, probeVersion,
      attemptId: current?.attempt_id, sha256: current?.image?.sha256, selfChecked: passed, reviewed,
      issues: fresh ? review.errors || [] : [],
      details: {
        requirements: (controls.requirements?.requirements || []).filter(row => asset.requirement_ids?.includes(row.requirement_id)),
        copies: (controls.copy_master?.entries || []).filter(row => asset.visible_copy_ids?.includes(row.copy_id)),
        prompt: typeof prompt?.prompt_zh === 'string' ? { text: prompt.prompt_zh, sha256: prompt.prompt_sha256, revisionId: prompt.effective_revision_id || asset.prompt_source_revision_id } : null,
        review: review ? { record: review, current: fresh, independent: fresh && !!review.reviewer_id && !!current?.producer_id && review.reviewer_id !== current.producer_id } : null,
      },
      history: history.map(a => ({ attemptId: a.attempt_id, status: a.status, ordinal: a.ordinal, createdAt: a.created_at, selected: a.attempt_id === current?.attempt_id })),
    };
  });
}
function assertGenerationBudget(snapshot, assetId) {
  const row = assetProgress(snapshot).find(a => a.assetId === assetId);
  if (row?.inScope && row.remaining === 0) throw Object.assign(new Error(`${assetId} 的授权生成额度已用完（${row.used}/${row.ceiling}）；保留现有结果，可导出合格图片或明确追加额度。`), { code: 'ATTEMPT_BUDGET_EXHAUSTED', assetId });
}
module.exports = { assetProgress, assertGenerationBudget };
