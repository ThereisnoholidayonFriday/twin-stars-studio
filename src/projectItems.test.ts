import { describe, expect, it } from 'vitest';
import { makeProject, initialState } from './data';
import { addCanvas, canvasProject, normalizeProject, patchCanvas, projectSupports } from './projectCanvases';
import { addConversation, activeConversationId, patchConversation, rootConversationId } from './projectConversations';
import { changeProjectItemLifecycle, patchProjectItem, pinnedFirst, projectTreeItems, toggleProjectItemPin } from './projectItems';
import { createProjectExport, recoverState, validateImportedProject } from './utils';
import { openModeProject } from './projectMode';

function fixture() {
  return addConversation(addCanvas(normalizeProject({ ...makeProject('项目', 'fine', true), tasks: [], messages: [] }), 'child-canvas', '子画布'), 'child-chat', '子对话');
}

describe('project and child management', () => {
  it('pins across child kinds without reordering canonical storage and persists on reload/export', () => {
    let p = fixture();
    const root = p.canvases![0].id;
    p = toggleProjectItemPin(p, 'canvas', 'child-canvas');
    expect(projectTreeItems(p)[0].id).toBe('child-canvas');
    expect(p.canvases![0].id).toBe(root);
    p = { ...p, pinnedAt: '2026-11-06T00:00:00.000Z' };
    expect(recoverState({ ...initialState(), projects: [p] }).projects[0].pinnedAt).toBe(p.pinnedAt);
    const imported = validateImportedProject(createProjectExport(p));
    expect(imported.canvases![1].pinnedAt).toBe(p.canvases![1].pinnedAt);
    const unpinned = toggleProjectItemPin(p, 'canvas', 'child-canvas');
    expect(projectTreeItems(unpinned)[0].id).toBe(rootConversationId(p));
    const a: { id: string; pinnedAt?: string } = { id: 'a' }, b = { id: 'b' }, c = { id: 'c', pinnedAt: p.pinnedAt };
    expect(pinnedFirst<{ id: string; pinnedAt?: string }>([a, b, c]).map(x => x.id)).toEqual(['c', 'a', 'b']);
  });
  it('archives and restores selected child content, falling back to an active view', () => {
    let p = fixture();
    p = patchCanvas(p, 'child-canvas', { nodes: [{ id: 'n', type: 'studio', position: { x: 0, y: 0 }, data: { kind: 'prompt', label: '保留', prompt: '完整提示词' } }] });
    p = changeProjectItemLifecycle(p, 'canvas', 'child-canvas', 'archive');
    expect(p.activeCanvasId).toBe(p.canvases![0].id);
    expect(canvasProject(p, 'child-canvas').activeCanvasId).toBe(p.canvases![0].id);
    expect(p.canvases![1].nodes[0].data.prompt).toBe('完整提示词');
    expect(patchCanvas(p, 'child-canvas', { nodes: [] })).toBe(p);
    p = changeProjectItemLifecycle(p, 'canvas', 'child-canvas', 'restore');
    expect(canvasProject(p, 'child-canvas').nodes[0].id).toBe('n');
    p = changeProjectItemLifecycle(p, 'workbench', 'child-chat', 'trash');
    expect(activeConversationId(p)).toBe(rootConversationId(p));
    expect(patchConversation(p, 'child-chat', { messages: [] })).toBe(p);
    expect(validateImportedProject(createProjectExport(p)).conversations![0].deletedAt).toBeTruthy();
  });
  it('manages default child rows independently from their project and retains shared assets', () => {
    let p = fixture();
    const root = p.canvases![0].id;
    const assets = p.assets;
    p = patchProjectItem(p, 'workbench', rootConversationId(p), { name: '默认对话新名称' });
    p = changeProjectItemLifecycle(p, 'canvas', root, 'archive');
    expect(p.archivedAt).toBeUndefined();
    expect(canvasProject(p).archivedAt).toBeUndefined();
    expect(p.activeCanvasId).toBe('child-canvas');
    p = changeProjectItemLifecycle(p, 'canvas', root, 'trash');
    p = changeProjectItemLifecycle(p, 'canvas', root, 'purge');
    expect(p.nodes).toEqual([]);
    expect(p.canvases![0].purgedAt).toBeTruthy();
    expect(projectTreeItems(p).some(c => c.id === root)).toBe(false);
    p = changeProjectItemLifecycle(p, 'workbench', rootConversationId(p), 'trash');
    expect(activeConversationId(p)).toBe('child-chat');
    p = changeProjectItemLifecycle(p, 'workbench', rootConversationId(p), 'purge');
    expect(projectTreeItems(p).some(c => c.id === rootConversationId(p))).toBe(false);
    expect(p.assets).toBe(assets);
    expect(validateImportedProject(createProjectExport(p)).canvases![0].purgedAt).toBeTruthy();
  });
  it('keeps an empty project manageable without reopening archived default views', () => {
    let p = normalizeProject({ ...makeProject('画布', 'quick', true), tasks: [], messages: [] });
    p = changeProjectItemLifecycle(p, 'canvas', p.canvases![0].id, 'trash');
    expect(projectSupports(p, 'canvas')).toBe(false);
    const state = { ...initialState(), projects: [p], activeProjectId: p.id };
    expect(openModeProject(state, p.id).view).toBe('home');
    p = addCanvas(p, 'new-canvas', '新画布');
    expect(projectSupports(p, 'canvas')).toBe(true);
    expect(canvasProject(p).activeCanvasId).toBe('new-canvas');
  });
  it('rejects purge before trash and malformed persisted pin metadata', () => {
    const p = fixture();
    expect(() => changeProjectItemLifecycle(p, 'canvas', 'child-canvas', 'purge')).toThrow('回收站');
    const exported = createProjectExport(p);
    exported.project.canvases![1].pinnedAt = 'invalid-date';
    expect(() => validateImportedProject(exported)).toThrow();
  });
});
