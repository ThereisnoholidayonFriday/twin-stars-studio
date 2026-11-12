const stages = [
  ['intake', '读取本地资料', '核对资料来源与读取覆盖，继续锁定产品和图需'],
  ['requirements', '锁定产品与图需', '核对产品保护项、准确文案和需求，继续联网研究'],
  ['research', '市场与视觉研究', '查看真实来源与设计判断，继续制定三方向方案'],
  ['outline', '三方向与逐图方案', '确认当前大纲、文案和预算，制作代表图'],
  ['samples', '代表图与方向选择', '查看实际样图，选择方向后制作整套'],
  ['production', '批量制作', '查看当前结果，进入独立终检'],
  ['review', '独立终检与返修', '检查质量记录，导出当前合格结果'],
  ['delivery', '交付', '成图、完整提示词、产品参考与版本记录已保存'],
];
function workflowStages(job, snapshot) {
  const done = { ...Object.fromEntries(Object.keys(job.milestones || {}).map(k => [k, true])), outline: !!job.outlineSource, samples: !!snapshot.state.approvals?.production?.valid, delivery: job.status === 'complete' };
  const waiting = job.waiting?.stage || ({ intake: 'intake', options: 'intake', outline: 'outline', direction: 'samples', source: 'delivery' }[job.waiting?.kind]);
  const current = waiting || stages.find(([key]) => !done[key])?.[0] || 'delivery';
  return stages.map(([key, title, next]) => ({ key, title, next, status: key === current && job.status !== 'complete' ? job.status === 'blocked' ? 'blocked' : job.status === 'waiting' ? 'waiting' : 'active' : done[key] ? 'complete' : 'pending', completedAt: job.milestones?.[key]?.completedAt }));
}
module.exports = { stages, workflowStages };
