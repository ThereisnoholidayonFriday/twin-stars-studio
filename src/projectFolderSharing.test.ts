import { expect, it } from 'vitest';
import { makeProject } from './data';
import { addCanvas, canvasProject, normalizeProject, patchCanvas } from './projectCanvases';
import { addConversation, conversationProject, patchConversation } from './projectConversations';
import { linkedFolderPatch, projectFolders } from './projectResources';
import { mergeSharedPatch } from './projectSharedPatch';

const folder = { id: 'folder-a', name: '产品资料', path: 'D:/资料', scope: 'p', category: 'product' };
it('shares folder additions, category and unlinking between chat, project resources and child canvases', () => {
  let p = addConversation(addCanvas(normalizeProject(makeProject('共享资料', 'fine')), 'child-canvas', '子画布'), 'child-chat', '子对话');
  p = patchConversation(p, 'child-chat', linkedFolderPatch(conversationProject(p, 'child-chat'), folder));
  expect(projectFolders(canvasProject(p, 'child-canvas'))).toEqual([folder]);
  p = patchCanvas(p, 'child-canvas', linkedFolderPatch(canvasProject(p, 'child-canvas'), { id: folder.id, name: folder.name, path: folder.path, scope: folder.scope }));
  expect(projectFolders(conversationProject(p, 'child-chat'))[0].category).toBe('product');
  p = patchCanvas(p, 'child-canvas', { linkedFolders: [], linkedFolder: undefined });
  expect(projectFolders(conversationProject(p, 'child-chat'))).toEqual([]);
});
it('keeps links added in another session and does not restore a revoked folder from an old snapshot', () => {
  const base = { ...makeProject('共享资料', 'fine'), linkedFolders: [folder] };
  const second = { ...folder, id: 'folder-b' };
  const third = { ...folder, id: 'folder-c' };
  const current = { ...base, linkedFolders: [second] };
  const patch = mergeSharedPatch(current, linkedFolderPatch(base, third), base);
  expect(patch.linkedFolders?.map(item => item.id)).toEqual(['folder-b', 'folder-c']);
});
