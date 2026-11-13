const gates = ['within_direction_consistency', 'within_direction_diversity', 'cross_direction_diversity', 'actual_use_readability', 'sequence', 'scope'];
function validateSetReview(value, assets) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.observations)) throw new Error('套图审核需要 gates 和 observations');
  const directions = new Set(assets.map(asset => asset.direction_id));
  for (const name of gates) {
    const gate = value.gates?.[name];
    if (!gate || !['pass', 'fail', 'not_applicable'].includes(gate.status) || !Array.isArray(gate.evidence) || !gate.evidence.length || gate.evidence.some(item => typeof item !== 'string' || !item.trim())) throw new Error('套图审核缺少实际观察：' + name);
    if (gate.status === 'not_applicable' && !(name === 'cross_direction_diversity' && directions.size === 1 || ['within_direction_consistency', 'within_direction_diversity'].includes(name) && assets.length === directions.size)) throw new Error('套图审核不能跳过：' + name);
  }
  if (gates.some(name => value.gates[name].status === 'fail')) {
    const scope = new Set(assets.map(asset => asset.asset_id));
    if (!Array.isArray(value.repairs) || !value.repairs.length || value.repairs.some(repair => !scope.has(repair.asset_id) || typeof repair.observations !== 'string' || !repair.observations.trim() || typeof repair.next_change !== 'string' || !repair.next_change.trim())) throw new Error('未通过的套图审核需要范围内图片的具体修复');
  }
  return value;
}
module.exports = { validateSetReview };
