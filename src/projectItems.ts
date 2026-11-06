import { isActiveItem, lifecyclePatch, projectIsBusy, type LifecycleAction } from './lifecycle';
import { normalizeProject } from './projectCanvases';
import { rootConversationId } from './projectConversations';
import type { Project, ProjectItemState } from './types';

export type ProjectItemKind = 'canvas' | 'workbench';
export type ProjectTreeItem = ProjectItemState & {
  id: string;
  name: string;
  kind: ProjectItemKind;
};

/** Stable sorting leaves the user's unpinned order intact. */
export function pinnedFirst<T extends { pinnedAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt) ||
    (a.pinnedAt && b.pinnedAt ? b.pinnedAt.localeCompare(a.pinnedAt) : 0));
}

export function projectTreeItems(project: Project): ProjectTreeItem[] {
  const p = normalizeProject(project);
  const rootChat = p.rootConversationState || {};
  return pinnedFirst([
    ...(p.kind !== 'canvas' && !rootChat.purgedAt ? [{ ...rootChat, id: rootConversationId(p), name: rootChat.name || p.name, kind: 'workbench' as const }] : []),
    ...(p.conversations || []).filter(c => !c.purgedAt).map(c => ({ ...c, kind: 'workbench' as const })),
    ...p.canvases!.filter(c => !c.purgedAt).map(c => ({ ...c, kind: 'canvas' as const })),
  ]);
}

export function patchProjectItem(project: Project, kind: ProjectItemKind, id: string, patch: ProjectItemState & { name?: string }): Project {
  const p = normalizeProject(project);
  if (kind === 'canvas') return { ...p, canvases: p.canvases!.map(c => c.id === id ? { ...c, ...patch } : c) };
  if (id === rootConversationId(p)) return { ...p, rootConversationState: { ...p.rootConversationState, ...patch } };
  return { ...p, conversations: p.conversations?.map(c => c.id === id ? { ...c, ...patch } : c) };
}

export function toggleProjectItemPin(project: Project, kind: ProjectItemKind, id: string): Project {
  const item = projectTreeItems(project).find(c => c.id === id && c.kind === kind);
  return item ? patchProjectItem(project, kind, id, { pinnedAt: item.pinnedAt ? undefined : new Date().toISOString() }) : project;
}

export function changeProjectItemLifecycle(project: Project, kind: ProjectItemKind, id: string, action: LifecycleAction): Project {
  let p = normalizeProject(project);
  const item = projectTreeItems(p).find(c => c.id === id && c.kind === kind);
  if (!item) return project;
  if (action === 'purge' && !item.deletedAt) throw new Error('请先将子项目移入回收站。');
  if (action !== 'restore' && projectIsBusy(p)) throw new Error('请先停止或暂停当前项目的任务，再管理子项目。');
  if (action === 'purge') {
    if (kind === 'canvas') {
      if (id === p.canvases![0].id) {
        // Keep the canonical root slot for legacy readers, with its deleted content removed.
        p = { ...p, nodes: [], edges: [], viewport: undefined, canvasChat: undefined,
          canvases: p.canvases!.map(c => c.id === id ? { id: c.id, name: c.name, nodes: [], edges: [], deletedAt: c.deletedAt, purgedAt: new Date().toISOString() } : c) };
      } else p = { ...p, canvases: p.canvases!.filter(c => c.id !== id) };
    } else if (id === rootConversationId(p)) {
      p = { ...p, messages: [], composerDraft: undefined, rootConversationState: { deletedAt: item.deletedAt, purgedAt: new Date().toISOString() } };
    } else p = { ...p, conversations: p.conversations?.filter(c => c.id !== id) };
  } else p = patchProjectItem(p, kind, id, lifecyclePatch(action));
  const active = projectTreeItems(p).filter(isActiveItem);
  if (!active.some(c => c.kind === 'canvas' && c.id === p.activeCanvasId)) p.activeCanvasId = active.find(c => c.kind === 'canvas')?.id;
  if (!active.some(c => c.kind === 'workbench' && c.id === p.activeConversationId)) p.activeConversationId = active.find(c => c.kind === 'workbench')?.id;
  return { ...p, updatedAt: new Date().toISOString() };
}
