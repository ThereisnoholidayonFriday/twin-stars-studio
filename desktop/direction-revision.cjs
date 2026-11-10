// Keep identity, requirements, copy, output contracts and every other direction immutable.
function mergeDirectionRevision(base, proposed, directionId) {
  const result = structuredClone(base);
  const target = result.directions?.directions?.findIndex(row => row.direction_id === directionId);
  const directions = proposed.directions?.directions?.filter(row => row.direction_id === directionId) || [];
  if (target == null || target < 0 || directions.length !== 1) throw new Error('修订缺少指定方向');
  result.directions.directions[target] = structuredClone(directions[0]);
  delete result.directions.outline_confirmation;
  const current = result.plan.assets.filter(row => row.direction_id === directionId);
  const revised = proposed.plan?.assets?.filter(row => row.direction_id === directionId) || [];
  if (revised.length !== current.length || new Set(revised.map(row => row.asset_id)).size !== current.length || revised.some(row => !current.some(old => old.asset_id === row.asset_id))) throw new Error('方向修订不能新增、删除或重命名资产；请单独确认范围变更');
  const creative = ['visual_description', 'creative_controls', 'visual_argument', 'shot_signature', 'layout', 'safe_area'];
  for (const asset of current) {
    const next = revised.find(row => row.asset_id === asset.asset_id);
    for (const key of creative) if (Object.hasOwn(next, key)) asset[key] = structuredClone(next[key]);
  }
  return result;
}
function mergeDirectionPrompts(current, proposed, directionIds, revisionId, approval) {
  const prompt_source = structuredClone(current.prompt_source), revision_ledger = structuredClone(current.revision_ledger), plan = structuredClone(current.plan);
  const affected = plan.assets.filter(a => directionIds.includes(a.direction_id));
  prompt_source.current_revision_id = revisionId;
  prompt_source.locked_control_hashes = structuredClone(proposed.prompt_source.locked_control_hashes);
  for (const asset of affected) {
    const index = prompt_source.asset_layers.findIndex(row => row.asset_id === asset.asset_id);
    const next = proposed.prompt_source.asset_layers.find(row => row.asset_id === asset.asset_id);
    if (index < 0 || !next) throw new Error('修订提示词缺少当前资产：' + asset.asset_id);
    // Freeze common layers. New direction rules are applied only as target asset overrides.
    prompt_source.asset_layers[index] = { ...prompt_source.asset_layers[index], effective_revision_id: revisionId, prompt_sections: {
      ...proposed.prompt_source.base_prompt_sections,
      ...proposed.prompt_source.direction_layers?.[asset.direction_id]?.prompt_sections,
      ...next.prompt_sections,
    } };
    asset.prompt_source_revision_id = revisionId;
  }
  revision_ledger.current_revision_id = revisionId;
  revision_ledger.revisions.push({ revision_id: revisionId, reason: '用户确认当前方向修订', affected_asset_ids: affected.map(a => a.asset_id), protected_elements: ['产品身份、原文文案、尺寸及其他方向'], changed_controls: ['directions'], approval_ref: approval.reference });
  return { plan, prompt_source, revision_ledger, prompt_package: proposed.prompt_package };
}
module.exports = { mergeDirectionRevision, mergeDirectionPrompts };
