export type ComposerAction = 'chat' | 'image' | 'workflow' | 'command';
export const composerActions: { id: ComposerAction; label: string; description: string; placeholder: string }[] = [
  { id: 'chat', label: '普通聊天', description: '只讨论与分析，不会因关键词启动工作流、执行任务命令或关联目录。', placeholder: '输入问题或讨论需求…' },
  { id: 'image', label: '生成图片', description: '按图片参数生成或修改图片，不会启动整套工作流。', placeholder: '描述要生成或修改的图片…' },
  { id: 'workflow', label: '启动工作流', description: '提交后准备完整项目流程；已有任务会打开进度，不重复启动。', placeholder: '描述项目目标、交付物与约束…' },
  { id: 'command', label: '任务命令', description: '仅控制已有工作流；无法识别的指令不会转为模型请求。', placeholder: '例如：暂停、继续、查看进度、更新资料、修改指定图片编号…' },
];
/** Explicit entry owns dispatch; replay retains the original operation, never the current tab. */
export function composerRoute(action: ComposerAction, replay?: { image: boolean }): ComposerAction {
  return replay ? (replay.image ? 'image' : 'chat') : action;
}

export function restoredComposerAction(value: unknown): ComposerAction {
  return composerActions.some(action => action.id === value) ? value as ComposerAction : 'chat';
}
