export function hasConversationDelivery(run: any): boolean {
  return !!run?.assetTasks?.length && !['outline', 'direction'].includes(run.waiting?.kind);
}
export function deliveryPresentation(delivery: any) {
  if (!delivery) return { title: '尚未生成交付包', description: '已有图片不等于已完成交付。完成检查后生成交付包。' };
  if (delivery.stale) return { title: '交付包已过期', description: '图片或记录已更新，旧包不能代表当前成果。请重新生成交付包。' };
  if (delivery.status === 'complete') return { title: '当前范围交付完成', description: '以本次交付清单为准，不代表项目所有历史图片或原始资料都已打包。' };
  if (delivery.status === 'partial') return { title: '部分交付', description: '仅交付本次清单内的合格图片，其余任务仍未完成。' };
  if (delivery.status === 'delivered_unreviewed') return { title: '未审核交付', description: '未完成终检，不应作为已验收成品使用。' };
  return { title: '交付记录待核对', description: '无法确认交付状态，请核对清单与当前任务记录。' };
}
export function focusProjectRun(projectId: string, detail: any, doc: Pick<Document, 'getElementById'> = document): boolean {
  if ((typeof detail === 'string' ? detail : detail?.projectId) !== projectId) return false;
  const root = doc.getElementById(`project-flow-${projectId}`);
  if (!root || root.closest('[hidden], [inert]')) return false;
  const target = detail?.target === 'delivery' ? root.querySelector<HTMLElement>('[data-run-delivery]') : root;
  if (!target) return false;
  target.scrollIntoView({ block: 'start', behavior: 'smooth' }); target.focus({ preventScroll: true }); return true;
}
