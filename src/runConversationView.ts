import { materialRecoveryView } from './materialRecoveryView';

/** Only measured progress; a failed parse never counts as a completed file. */
export function runConversationView(run: any, pendingAction = '') {
  const stage = run.stages?.find((step: any) => ['active', 'waiting', 'blocked'].includes(step.status));
  const titles: Record<string, string> = { options: '确认制作选项', intake: '需要补充资料', outline: '确认视觉方案', direction: '选择样图方向', source: '确认源文件范围', stage: '确认本步结果' };
  let title = titles[run.waiting?.kind] || stage?.title || run.label || '准备项目';
  if (run.status === 'running' && !run.waiting && stage?.key === 'intake') {
    const activity = run.activity?.label || run.label || '';
    if (/汇总已完成/.test(activity)) title = '整理资料结论与制作选项';
    else if (/扫描并解析/.test(activity)) title = '解析项目资料';
    else title = '读取与分析资料';
  }
  if (pendingAction === 'runs.pause' || run.status === 'paused' && run.workerActive) title = '正在暂停';
  else if (pendingAction === 'runs.resume') title = '正在恢复进度';
  else if (run.storage?.state === 'failed') title = '保存待恢复';
  else if (run.status === 'blocked') title = ({parse:'文件待补读',model_unknown:'请求结果待核对',storage:'保存待恢复',authorization:'资料访问待处理'} as Record<string,string>)[run.failure?.kind] || '需要处理';
  else if (run.status === 'paused') title = '已暂停';
  else if (run.status === 'queued') title = run.queuePosition > 0 ? `排队中 · 第 ${run.queuePosition} 位` : '排队中';
  else if (run.status === 'complete') title = '制作完成';
  else if (run.status === 'delivered_unreviewed') title = '已交付 · 尚未审核';
  else if (run.status === 'cancelled') title = '已停止';
  const completeFiles = (run.coverage || []).filter((row: any) => row.total > 0 && !materialRecoveryView([row]).unread.length).length;
  const coverage = run.coverage?.length ? `资料 ${completeFiles}/${run.coverage.length} 个文件已读` : '';
  const assets = run.assetTasks?.filter((asset: any) => asset.inScope) || [];
  const production = assets.length ? `终检通过 ${assets.filter((asset: any) => asset.reviewed).length}/${assets.length} 张` : '';
  return { title, progress: [coverage, production].filter(Boolean).join(' · ') };
}
