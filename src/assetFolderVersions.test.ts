import { expect, it } from 'vitest';
import { initialState, makeProject } from './data';
import { collectAssets, reuseAssetFolder, updateAssetFolder, saveSharedAssetVersion, manageSharedAsset, unlinkAssetFolder } from './assetLibrary';
import { folderReference, folderReferenceAssets, folderReferenceImpact } from './assetFolderVersions';
import { callAssetFolder } from './assetFolderIntegration';
import { mergeSharedPatch } from './projectSharedPatch';
import { createProjectExport, recoverState, validateImportedProject } from './utils';

function fixture() {
  const project = makeProject('目标', 'fine');
  project.assets = []; project.cover = '/images/chair.jpg';
  const asset = { ...makeProject('来源', 'quick', true).assets[0], id: 'original', parentId: undefined, version: 1, folderId: 'f' };
  return { ...initialState(), projects: [project], assetFolders: [{ id: 'f', name: '原片', categoryId: undefined as string | undefined }], sharedAssets: [asset] };
}

it('pins membership and image versions until explicit adoption; historical references survive source deletion', () => {
  const state = fixture(), id = state.projects[0].id;
  const pinned = reuseAssetFolder(state, 'f', id), old = folderReference(pinned.projects[0], 'f')!;
  const copy = pinned.projects[0].assets[0];
  let changed = saveSharedAssetVersion(pinned, 'original', { ...state.sharedAssets[0], id: 'v2', url: 'data:image/png;base64,new' });
  changed = { ...changed, sharedAssets: [...changed.sharedAssets!, { ...state.sharedAssets[0], id: 'added' }] };
  const impact = folderReferenceImpact(changed, changed.projects[0], 'f');
  expect(impact.updated.map(asset => asset.id)).toEqual(['v2']);
  expect(impact.added.map(asset => asset.id)).toEqual(['added']);
  const repeat = reuseAssetFolder(changed, 'f', id);
  expect(folderReferenceAssets(repeat.projects[0], 'f')).toEqual([copy]);
  const latest = updateAssetFolder(changed, 'f', id);
  expect(latest.projects[0].assetFolderReferences).toHaveLength(2);
  expect(latest.projects[0].assetFolderReferences![0]).toBe(old);
  expect(folderReferenceAssets(latest.projects[0], 'f').map(asset => asset.sharedAssetId)).toEqual(['v2', 'added']);
  expect(latest.projects[0].assets).toContain(copy);
  for (const source of changed.sharedAssets!) changed = manageSharedAsset(manageSharedAsset(changed, source.id, 'trash'), source.id, 'purge');
  const call = callAssetFolder(changed, 'f', { projectId: id, mode: 'workbench' });
  expect(call.assets).toEqual([copy]);
  expect(folderReferenceImpact(changed, changed.projects[0], 'f').removed).toHaveLength(1);
});

it('reports a missing or archived project copy instead of silently rebinding it', () => {
  const state = fixture(), id = state.projects[0].id;
  const pinned = reuseAssetFolder(state, 'f', id);
  for (const assets of [[], pinned.projects[0].assets.map(asset => ({ ...asset, archivedAt: '2026-11-09' }))]) {
    const broken = { ...pinned, projects: [{ ...pinned.projects[0], assets }] };
    expect(folderReferenceImpact(broken, broken.projects[0], 'f').unavailable).toHaveLength(1);
    expect(() => reuseAssetFolder(broken, 'f', id)).toThrow('项目副本不可用');
    expect(folderReferenceAssets(updateAssetFolder(broken, 'f', id).projects[0], 'f')).toHaveLength(1);
  }
  const unlinked = unlinkAssetFolder(pinned, 'f', id);
  expect(unlinked.projects[0].assets).toBe(pinned.projects[0].assets);
  expect(unlinked.projects[0].assetFolderReferences).toBe(pinned.projects[0].assetFolderReferences);
});

it('freezes legacy linked copies without importing later additions', () => {
  const state = fixture(), id = state.projects[0].id;
  state.projects[0].linkedAssetFolderIds = ['f'];
  state.projects[0].assets = [{ ...state.sharedAssets[0], id: 'old-copy', sharedAssetId: 'original', name: '项目自己的名字' }];
  state.sharedAssets.push({ ...state.sharedAssets[0], id: 'new' });
  const pinned = reuseAssetFolder(state, 'f', id);
  expect(pinned.projects[0].assets).toHaveLength(1);
  expect(folderReferenceAssets(pinned.projects[0], 'f')[0].name).toBe('项目自己的名字');
});

it('migrates the imported legacy version even when its library source was archived after a newer version arrived', () => {
  const state = fixture(), project = state.projects[0];
  project.linkedAssetFolderIds = ['f'];
  project.assets = [{ ...state.sharedAssets[0], id: 'old-copy', sharedAssetId: 'original' }];
  const changed = manageSharedAsset(saveSharedAssetVersion(state, 'original', { ...state.sharedAssets[0], id: 'v2', url: 'data:image/png;base64,new' }), 'original', 'archive');
  const pinned = reuseAssetFolder(changed, 'f', project.id);
  expect(folderReference(pinned.projects[0], 'f')!.members.map(member => member.sharedAssetId)).toEqual(['original']);
  expect(folderReferenceAssets(pinned.projects[0], 'f').map(asset => asset.id)).toEqual(['old-copy']);
  expect(folderReferenceImpact(pinned, pinned.projects[0], 'f').updated.map(asset => asset.id)).toEqual(['v2']);
});

it('retains snapshots on local recovery and clears local identities from portable transfers', () => {
  const state = fixture(), pinned = reuseAssetFolder(state, 'f', state.projects[0].id);
  const recovered = recoverState(JSON.parse(JSON.stringify(pinned)));
  expect(recovered.projects[0].assetFolderReferences).toEqual(pinned.projects[0].assetFolderReferences);
  const exported = createProjectExport(pinned.projects[0]);
  expect(exported.project.assetFolderReferences).toBeUndefined();
  const imported = validateImportedProject({ ...exported, project: { ...exported.project, assetFolderReferences: pinned.projects[0].assetFolderReferences } });
  expect(imported.assetFolderReferences).toBeUndefined();
  expect(imported.assets).toHaveLength(1);
  expect(recoverState({ ...pinned, projects: [{ ...pinned.projects[0], assetFolderReferences: 'bad' as never }] }).projects[0].assetFolderReferences).toEqual([]);
});

it('merges concurrent snapshot additions without dropping already saved history', () => {
  const state = fixture(), base = state.projects[0];
  const first = reuseAssetFolder(state, 'f', base.id).projects[0];
  const other = reuseAssetFolder(state, 'f', base.id).projects[0];
  const patch = mergeSharedPatch(first, { assetFolderReferences: other.assetFolderReferences }, base);
  expect(patch.assetFolderReferences).toHaveLength(2);
});

it('collects a selection into its chosen category, folder and tags while preserving source ownership', () => {
  const state = fixture(), project = state.projects[0];
  project.assets = [{ ...state.sharedAssets[0], id: 'project-image' }];
  state.assetCategories = [{ id: 'product', name: '产品' }];
  state.assetFolders = [{ id: 'dest', name: '精选', categoryId: 'product' }];
  const saved = collectAssets(state, project.id, ['project-image'], { categoryId: 'product', folderId: 'dest', tags: ['主图', ' 主图 '] });
  expect(saved.projects[0]).toBe(project);
  expect(saved.sharedAssets!.at(-1)).toMatchObject({ sourceProjectId: project.id, sourceAssetId: 'project-image', folderId: 'dest', categoryId: 'product', tags: ['主图'] });
  expect(() => collectAssets(state, project.id, ['project-image'], { folderId: 'missing' })).toThrow('不存在');
  expect(collectAssets(saved, project.id, ['project-image'], { folderId: 'dest' }).sharedAssets).toHaveLength(2);
});
