import type { Asset, ModelConfig, Project } from './types';
import { memberTaskIssue, projectMemberModels } from './projectMembers';

export type CoordinatorConfig = {
  analysisModelId?: string;
  visionModelId?: string;
  imageModelId?: string;
  reviewModelId?: string;
};
export const coordinatorRoles = [
  { key: 'analysisModelId', label: '推理与策划', task: 'chat', description: '读图需、拆任务、写完整提示词' },
  { key: 'visionModelId', label: '产品与资料识别', task: 'vision', description: '读取真实产品图、文档嵌图与参考' },
  { key: 'imageModelId', label: '图片生成与修正', task: 'edit', description: '携带产品身份参考生成完整画面' },
  { key: 'reviewModelId', label: '独立终检', task: 'vision', description: '独立上下文检查产品、图需、文案与整套图片' },
] as const;
export function coordinatorAssignments(project: Project, models: ModelConfig[]) {
  const members = projectMemberModels(project, models);
  return coordinatorRoles.map(role => {
    const candidates = members.filter(model => !memberTaskIssue(model, role.task) && (role.key !== 'imageModelId' || !memberTaskIssue(model, 'generate')));
    const selectedId = project.coordinator?.[role.key];
    const preferredId = role.key === 'imageModelId' ? project.generationModelId : project.activeChatModelId;
    const selected = selectedId ? candidates.find(model => model.id === selectedId) : candidates.find(model => model.id === preferredId) || candidates[0];
    return { ...role, candidates, selected, issue: selected ? '' : selectedId ? '已指定的成员不可用，请重新选择' : '请添加具有相应能力的项目成员' };
  });
}
export const coordinatorStatus: Record<string, string> = {
  queued: '待执行', running: '执行中', waiting: '等你确认', paused: '已暂停',
  blocked: '待处理', complete: '已完成', cancelled: '已取消', delivered_unreviewed: '未审核交付',
};
export function currentRunAssetStatus(asset: Asset, records: { attemptId: string; reviewed: boolean; sha256?: string }[]): Asset['status'] {
  if (!asset.id.startsWith('skill-')) return asset.status;
  const record = records.find(item => asset.id === `skill-${item.attemptId}`);
  return record?.reviewed && (!record.sha256 || asset.runImage?.sha256 === record.sha256) ? 'approved' : 'pending';
}
