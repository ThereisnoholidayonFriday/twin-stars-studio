import type { Project } from "./types";
import { mergeSharedPatch } from "./projectSharedPatch";
import { attachProjectHistory } from './projectHistory';
import { isActiveItem } from './lifecycle';

export const rootConversationId = (p: Project) => `${p.id}-chat`;
export const activeConversationId = (p: Project) =>
  p.conversations?.some((c) => c.id === p.activeConversationId && isActiveItem(c))
    ? p.activeConversationId!
    : p.kind !== 'canvas' && isActiveItem(p.rootConversationState || {}) ? rootConversationId(p) : p.conversations?.find(isActiveItem)?.id || rootConversationId(p);
export const isChildConversation = (p: Project) =>
  !!p.conversations?.some((c) => c.id === p.activeConversationId);
export function conversationProject(
  p: Project,
  id = activeConversationId(p),
): Project {
  const child = p.conversations?.find((c) => c.id === id && isActiveItem(c));
  if (!child) return attachProjectHistory({ ...p, ...(isActiveItem(p.rootConversationState || {}) ? {} : { messages: [], composerDraft: undefined }), activeConversationId: rootConversationId(p) }, p, 'workbench', rootConversationId(p));
  // Free conversations share product evidence, but do not start another project coordinator.
  return attachProjectHistory({
    ...p,
    activeConversationId: child.id,
    messages: child.messages,
    composerDraft: child.composerDraft,
    composerSession: child.composerSession,
    kind: "chat",
    category: "fine",
    skillRunId: undefined,
    skillBinding: undefined,
    maxWorkflow: undefined,
  }, p, 'workbench', child.id);
}
export function patchConversation(
  p: Project,
  id: string,
  patch: Partial<Project>,
  base?: Project,
): Project {
  if (id === rootConversationId(p))
    return isActiveItem(p.rootConversationState || {}) ? { ...p, ...mergeSharedPatch(p, patch, base) } : p;
  const child = p.conversations?.find((c) => c.id === id && isActiveItem(c));
  if (!child) return p;
  const merged = mergeSharedPatch(conversationProject(p, id), patch, base);
  const {
    messages,
    composerDraft,
    composerSession,
    activeConversationId: _active,
    conversations: _conversations,
    kind: _kind,
    category: _category,
    skillRunId: _run,
    skillBinding: _binding,
    maxWorkflow: _workflow,
    ...shared
  } = merged;
  const local = {
    ...(messages !== undefined ? { messages } : {}),
    ...(composerSession !== undefined ? { composerSession } : {}),
    ...(composerDraft !== undefined ? { composerDraft } : {}),
  };
  return {
    ...p,
    ...shared,
    conversations: p.conversations!.map((c) =>
      c.id === id ? { ...c, ...local } : c,
    ),
  };
}
export function addConversation(p: Project, id: string, name: string): Project {
  if (
    !name.trim() ||
    id === rootConversationId(p) ||
    p.conversations?.some((c) => c.id === id)
  )
    return p;
  return {
    ...p,
    activeConversationId: id,
    conversations: [
      ...(p.conversations || []),
      { id, name: name.trim().slice(0, 120), messages: [], composerDraft: [] },
    ],
  };
}
export function archiveConversation(
  p: Project,
  id: string,
  archivedAt?: string,
): Project {
  return {
    ...p,
    activeConversationId:
      p.activeConversationId === id && archivedAt
        ? undefined
        : p.activeConversationId,
    conversations: p.conversations?.map((c) =>
      c.id === id ? { ...c, archivedAt } : c,
    ),
  };
}

export function adoptConversationProposal(project: Project, conversationId: string, messageId: string): Project {
  const conversation = project.conversations?.find(item => item.id === conversationId && isActiveItem(item));
  const message = conversation?.messages.find(item => item.id === messageId && !item.deletedAt && item.delivery === 'complete' && item.role !== 'user');
  if (!conversation || !message) throw new Error('原方案已不可用，请在子对话中重新选择。');
  if (!isActiveItem(project.rootConversationState || {})) throw new Error('请先恢复项目主对话，再提交方案。');
  const exists = project.messages.some(item => item.proposalSource?.conversationId === conversationId && item.proposalSource.messageId === messageId);
  return { ...project, kind: project.kind === 'canvas' ? 'chat' : project.kind, activeConversationId: rootConversationId(project), workspaceSection: 'conversation',
    messages: exists ? project.messages : [...project.messages, { id: crypto.randomUUID(), role: 'system', time: new Date().toISOString(), text: `已采纳来自「${conversation.name}」的方案：\n${message.text}`, assetIds: message.assetIds, proposalSource: { conversationId, messageId } }],
    composerDraft: exists ? project.composerDraft : [...(project.composerDraft || []), { type: 'text', text: `\n按以下选定方案继续制作（来源：${conversation.name}）：\n${message.text}` }],
  };
}
