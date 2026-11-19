/** User-selected research scope. Missing flags preserve an existing explicit skip. */
function researchChoice(choices, policy) {
  if (choices.research_enabled !== undefined && typeof choices.research_enabled !== 'boolean') throw new Error('请明确选择是否进行外部研究。');
  return choices.research_enabled ?? !policy?.workflow_overrides?.skip?.includes('research');
}
function researchPolicy(policy, enabled, source) {
  const previous = policy.workflow_overrides?.skip || [];
  const skip = enabled ? previous.filter(stage => stage !== 'research') : [...new Set([...previous, 'research'])];
  if (!skip.length) { const next = { ...policy }; delete next.workflow_overrides; return next; }
  return { ...policy, workflow_overrides: { ...policy.workflow_overrides, source, skip } };
}
function skippedResearchBundle(projectId, reason = '用户明确选择仅使用现有项目资料；未进行外部研究。') {
  return { research: { schema_version: '6.0', project_id: projectId, status: 'skipped_by_user', limitations: reason }, aesthetics: { schema_version: '6.0', project_id: projectId, status: 'skipped_by_user', limitations: reason + ' 不提供外部美学取材证据。' } };
}
async function honorResearchSkip(job, controller, save) {
  const { controls } = await controller.snapshot(job.id);
  if (!controls.policy?.workflow_overrides?.skip?.includes('research')) return false;
  await controller.command(job.id, 'bind-bundle', skippedResearchBundle(job.projectId));
  job.settings.research_enabled = false;
  job.researchDone = true;
  await save(job);
  return true;
}
async function reconcileResearchState(job, controller, save) {
  const { controls } = await controller.snapshot(job.id), policy = controls.policy || {};
  const skipped = !!policy.workflow_overrides?.skip?.includes('research');
  const source = policy.commercial_workflow?.confirmation?.source;
  const uncommittedSelection = source?.reference?.startsWith('studio-ui:options:') && source.reference !== job.optionsSource?.reference && source.reference !== job.researchRecoverySource;
  const skippedRecords = controls.research?.status === 'skipped_by_user' && controls.aesthetics?.status === 'skipped_by_user';
  const incompleteResearch = [controls.research?.status, controls.aesthetics?.status].some(status => ['pending', 'skipped_by_user'].includes(status));
  const changed = uncommittedSelection || (skipped && (!skippedRecords || job.settings?.research_enabled !== false || !job.researchDone)) || (!skipped && (job.settings?.research_enabled === false || incompleteResearch && (job.researchDone || job.compiled || job.outlineDraft || job.outlineSource)));
  if (!changed) return false;
  job.settings ||= {};
  job.settings.research_enabled = !skipped;
  job.researchDone = skipped;
  job.outlineDraft = null; job.outlineSource = null; job.outlineControlsApproval = null; job.compiled = false;
  for (const key of ['research', 'outline', 'samples', 'production', 'review', 'delivery']) if (job.milestones) delete job.milestones[key];
  if (skipped && !skippedRecords) await controller.command(job.id, 'bind-bundle', skippedResearchBundle(job.projectId));
  if (uncommittedSelection) {
    job.researchRecoverySource = source.reference;
    job.waiting = { kind: 'options', version: require('./service-storage.cjs').hash([job.evidence, job.gradeInfo]) };
    job.status = 'waiting'; job.label = '制作选项提交后保存中断，请重新确认；尚未发送研究请求';
  } else if (job.waiting && ['outline', 'direction', 'stage'].includes(job.waiting.kind)) {
    job.waiting = null; job.status = 'paused'; job.label = '研究范围已核对，旧方案需要更新，请继续执行';
  }
  await save(job);
  return true;
}
module.exports = { reconcileResearchState, researchChoice, researchPolicy, skippedResearchBundle, honorResearchSkip };
