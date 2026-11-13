import { afterEach, expect, it, vi } from 'vitest';
import { makeProject } from './data';
import { extractMaxProject } from './studioServices';
vi.mock('./projectFolderImport', () => ({ importProjectFolders: async (getProject: () => unknown) => ({ project: getProject(), report: { failed: 0 } }) }));
afterEach(() => vi.unstubAllGlobals());
it('resolves folder grants without sending image/canvas history and retains the full local project', async () => {
  const project = makeProject('large project');
  project.assets = [{ id: 'image', url: 'data:image/png;base64,' + 'a'.repeat(65536) } as any];
  project.linkedFolders = [{ id: 'folder', name: 'source', path: 'D:/source' } as any];
  const call = vi.fn(async () => ({ ok: true, data: project.linkedFolders }));
  vi.stubGlobal('window', { studioDesktop: { services: { call } } });
  const result = await extractMaxProject(project, '', vi.fn());
  expect(call).toHaveBeenCalledWith('materials.projectFolders', { project: { id: project.id, linkedFolders: project.linkedFolders, linkedFolder: undefined }, prompt: '' });
  expect(result.assets).toBe(project.assets);
  expect(result.nodes).toBe(project.nodes);
});
