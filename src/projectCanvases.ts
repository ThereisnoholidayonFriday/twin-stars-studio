import type { Project, ProjectCanvas } from './types';
import { attachProjectHistory } from './projectHistory';
import { isActiveItem } from './lifecycle';

export function normalizeProject(project: Project): Project {
  if (project.projectSchema === 2 && project.canvases?.length) {
    const root = project.canvases[0];
    if (root.nodes === project.nodes && root.edges === project.edges && root.canvasChat === project.canvasChat && root.viewport === project.viewport) return project;
    return { ...project, canvases: [{ ...root, nodes: project.nodes, edges: project.edges, canvasChat: project.canvasChat, viewport: project.viewport }, ...project.canvases.slice(1)] };
  }
  const kind = project.kind || (project.mode === 'canvas' || (!project.mode && project.category === 'quick') ? 'canvas' : project.skillRunId || project.maxWorkflow || project.category === 'set' ? 'decision' : 'chat');
  const canvas: ProjectCanvas = { id: `${project.id}-canvas`, name: '默认画布', nodes: project.nodes || [], edges: project.edges || [], viewport: project.viewport, canvasChat: project.canvasChat };
  return { ...project, projectSchema: 2, kind, canvases: [canvas], activeCanvasId: canvas.id };
}
export function canvasProject(project: Project, canvasId?: string): Project {
  const p = project.projectSchema === 2 && project.canvases?.length ? project : normalizeProject(project);
  const canvas = p.canvases!.find(c => c.id === (canvasId || p.activeCanvasId) && isActiveItem(c)) || p.canvases!.find(isActiveItem);
  if (!canvas) return { ...p, nodes: [], edges: [], canvasChat: [], composerDraft: undefined, canvasDraft: undefined, canvasUndo: undefined, activeCanvasId: undefined };
  return attachProjectHistory({ ...p, nodes: canvas.nodes, edges: canvas.edges, viewport: canvas.viewport, canvasChat: canvas.canvasChat, composerDraft: canvas.composerDraft, canvasDraft: canvas.canvasDraft, canvasUndo: canvas.canvasUndo, activeCanvasId: canvas.id, activeConversationId: undefined }, p, 'canvas', canvas.id);
}
export function patchCanvas(project: Project, canvasId: string, patch: Partial<Project>): Project {
  const p = normalizeProject(project);
  if (!p.canvases!.some(c => c.id === canvasId && isActiveItem(c))) return p;
  const { nodes, edges, viewport, canvasChat, composerDraft, canvasDraft, canvasUndo, ...shared } = patch;
  const local = Object.fromEntries(Object.entries({ nodes, edges, viewport, canvasChat, composerDraft, canvasDraft, canvasUndo }).filter(([,v]) => v !== undefined));
  const canvases = p.canvases!.map(c => c.id === canvasId ? { ...c, ...local } : c);
  // Legacy readers continue to see the default canvas, never a child canvas's layout.
  const root = canvases[0];
  return { ...p, ...shared, canvases, nodes: root.nodes, edges: root.edges, viewport: root.viewport, canvasChat: root.canvasChat };
}
export function addCanvas(project: Project, id: string, name: string): Project {
  const p = normalizeProject(project);
  return { ...p, activeCanvasId: id, canvases: [...p.canvases!, { id, name, parentId: p.canvases![0].id, nodes: [], edges: [] }] };
}
export function removeCanvas(project: Project, id: string): Project {
  const p = normalizeProject(project);
  if (id === p.canvases![0].id) throw new Error('默认画布不能删除');
  return { ...p, canvases: p.canvases!.filter(c => c.id !== id), activeCanvasId: p.activeCanvasId === id ? p.canvases![0].id : p.activeCanvasId };
}
export function projectSupports(project: Project, mode: 'canvas' | 'workbench') {
  const p = normalizeProject(project);
  return mode === 'canvas' ? p.canvases!.some(isActiveItem) : (p.kind !== 'canvas' && isActiveItem(p.rootConversationState || {})) || !!p.conversations?.some(isActiveItem);
}
