// New image-card revisions are bound to the actual selected version. Legacy
// callers without expectedRevision keep their existing contract.
function assertImageRevision(value, snapshot, currentBudgetVersion) {
  const expected = value.expectedRevision;
  if (!expected) return;
  const scope = snapshot.state.approvals.production?.valid ? snapshot.state.approvals.production : snapshot.state.approvals.plan;
  const fail = () => { throw Object.assign(new Error('图片、范围或额度已变化，请重新打开当前图片后确认修订。'), { code: 'IMAGE_REVISION_STALE' }); };
  if (!expected.assetId || !expected.attemptId || !expected.sha256 || !expected.budgetVersion || !scope?.valid || !scope.asset_ids.includes(expected.assetId)) fail();
  if (!Array.isArray(value.assetIds) || value.assetIds.length !== 1 || value.assetIds[0] !== expected.assetId || typeof value.request !== 'string' || !value.request.trim() || value.request.length > 6000) fail();
  const selected = snapshot.state.selected_candidates[expected.assetId];
  const attempt = snapshot.state.attempts.find(item => item.attempt_id === selected);
  if (selected !== expected.attemptId || attempt?.image?.sha256 !== expected.sha256 || currentBudgetVersion !== expected.budgetVersion) fail();
}
module.exports = { assertImageRevision };
