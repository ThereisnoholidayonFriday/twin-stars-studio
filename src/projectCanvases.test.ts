import { expect, it } from 'vitest';
import { makeProject, initialState } from './data';
import { normalizeProject, addCanvas, patchCanvas, canvasProject, removeCanvas } from './projectCanvases';
import { activateProjectMode, normalizeProjectModes } from './projectMode';
import { createProjectExport, validateImportedProject } from './utils';

it('migrates once, retaining identity, graph, history and pinned execution', () => {
  const legacy = makeProject('旧方案', 'set', true); legacy.skillRunId = 'pinned-run';
  const p = normalizeProject(legacy);
  expect(p.id).toBe(legacy.id); expect(p.canvases![0].nodes).toBe(legacy.nodes);
  expect(p.skillRunId).toBe('pinned-run'); expect(normalizeProject(p)).toBe(p);
});
it('shares resources while keeping background writes and drafts bound to their canvas', () => {
  let p = addCanvas(normalizeProject(makeProject('项目', 'fine', true)), 'child', '子画布');
  const root = p.canvases![0].id;
  const originalNodes = p.nodes;
  p = patchCanvas(p, 'child', { nodes: [{ id: 'child-node', position: { x: 1, y: 2 }, data: { kind: 'prompt', label: '提示词', prompt: 'hello' } }], composerDraft: [{ type: 'text', text: '子画布草稿' }] });
  p = { ...p, activeCanvasId: root };
  p = patchCanvas(p, 'child', { canvasChat: [{ id: 'reply', role: 'assistant', content: '后台完成', time: 'now' }] });
  expect(canvasProject(p, 'child').nodes[0].id).toBe('child-node');
  expect(canvasProject(p, root).nodes).toBe(originalNodes);
  expect(canvasProject(p, root).composerDraft).toBeUndefined();
  expect(canvasProject(p, 'child').assets).toBe(p.assets);
  expect(removeCanvas(p, 'child').assets).toBe(p.assets);
  expect(p.canvases![1].canvasChat![0].content).toBe('后台完成');
});
it('opens the same ChatStars project in both modes and preserves separate old copies', () => {
  const p = normalizeProject(makeProject('Chat', 'fine'));
  const state = normalizeProjectModes({ ...initialState(), projects: [p], activeProjectId: p.id, activeMode: 'workbench' });
  expect(activateProjectMode(state, 'canvas').activeProjectId).toBe(p.id);
  const duplicate = { ...p, id: 'old-copy', sourceProjectId: p.id };
  expect(normalizeProjectModes({ ...state, projects: [p, duplicate] }).projects).toHaveLength(2);
});
it('exports every canvas and rejects invalid child graphs on import', () => {
  const p = addCanvas(normalizeProject(makeProject('导出', 'fine', true)), 'child', '详情');
  const exported = createProjectExport(p);
  expect(validateImportedProject(exported).canvases).toHaveLength(2);
  exported.project.canvases![1].nodes = [{ id: 'bad', position: { x: NaN, y: 0 }, data: { kind: 'prompt', label: 'bad' } }];
  expect(() => validateImportedProject(exported)).toThrow();
});
