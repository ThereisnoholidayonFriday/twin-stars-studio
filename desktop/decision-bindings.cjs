const {hash}=require('./service-storage.cjs');
function budgetVersion(snapshot){return hash([snapshot.state.attempts,snapshot.state.budget_extensions,snapshot.state.approvals,snapshot.controls.plan]);}
function assertSourceBinding(job,snapshot,assetId,expected){
  const attempt=snapshot.state.attempts.find(a=>a.attempt_id===snapshot.state.selected_candidates[assetId]);
  if(job.waiting?.kind!=='source'||!expected||expected.waitingVersion!==job.waiting.version||!attempt?.image||expected.attemptId!==attempt.attempt_id||expected.sha256!==attempt.image.sha256)throw new Error('当前图片或源文件确认已更新，请重新查看并确认');
  const source=snapshot.controls.policy.commercial_workflow.source_export;
  if(!source.enabled||!source.asset_ids.includes(assetId)||!snapshot.state.approvals.production?.asset_ids.includes(assetId))throw new Error('此图片不在已选择的源文件范围');
  return attempt;
}
module.exports={budgetVersion,assertSourceBinding};
