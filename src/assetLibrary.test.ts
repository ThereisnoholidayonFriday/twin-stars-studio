import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  addSharedAssets,
  collectAsset,
  manageSharedAsset,
  reuseAsset,
  renameSharedAsset,
  renameProjectAsset,
  saveSharedAssetVersion,
  reuseAssetFolder,
  unlinkAssetFolder,
  updateAssetFolder,
} from "./assetLibrary";
import { changeProjectLifecycle } from "./lifecycle";
import { recoverState } from "./utils";
import { normalizeProjectModes } from "./projectMode";

function fixture() {
  const source = makeProject("Source", "set", true);
  const target = makeProject("Target", "quick");
  source.tasks = [];
  source.messages = [];
  source.maxWorkflow = undefined;
  source.assets[0].parentId = "old-version";
  source.assets[0].referenceAssetIds = ["reference"];
  source.assets[0].layers = [
    {
      id: "layer",
      type: "text",
      name: "Title",
      x: 0,
      y: 0,
      text: "Original",
      visible: true,
    },
  ];
  return {
    ...initialState(),
    projects: [source, target],
    activeProjectId: source.id,
  };
}
describe("公共资产库", () => {
  it("pins a folder with descendants and imports new assets only after explicit update", () => {
    let state = fixture();
    const [source, target] = state.projects;
    state = {
      ...state,
      assetFolders: [
        { id: "root", name: "产品" },
        { id: "child", name: "细节", parentId: "root" },
      ],
      sharedAssets: [
        { ...source.assets[0], id: "first", folderId: "root" },
        { ...source.assets[0], id: "second", folderId: "child" },
        {
          ...source.assets[0],
          id: "archived",
          folderId: "child",
          archivedAt: "2026-01-01",
        },
        { ...source.assets[0], id: "elsewhere" },
      ],
    };
    state = reuseAssetFolder(state, "root", target.id);
    expect(state.projects[1].linkedAssetFolderIds).toEqual(["root"]);
    expect(
      state.projects[1].assets
        .slice(target.assets.length)
        .map((a) => a.sharedAssetId),
    ).toEqual(["first", "second"]);
    const copied = state.projects[1].assets.at(-1)!;
    copied.name = "项目内编辑";
    state = reuseAssetFolder(state, "root", target.id);
    expect(state.projects[1].assets).toHaveLength(target.assets.length + 2);
    expect(state.projects[1].assets.at(-1)!.name).toBe("项目内编辑");
    expect(state.sharedAssets![1].name).not.toBe("项目内编辑");
    state = addSharedAssets(state, [
      { ...source.assets[0], id: "new", folderId: "child" },
    ]);
    state = reuseAssetFolder(state, "root", target.id);
    expect(state.projects[1].assets).toHaveLength(target.assets.length + 2);
    state = updateAssetFolder(state, 'root', target.id);
    expect(state.projects[1].assets).toHaveLength(target.assets.length + 3);
    const copies = state.projects[1].assets;
    state = unlinkAssetFolder(state, "root", target.id);
    expect(state.projects[1].linkedAssetFolderIds).toEqual([]);
    expect(state.projects[1].assets).toBe(copies);
    expect(state.projects[0]).toBe(source);
    expect(() => reuseAssetFolder(state, "missing", target.id)).toThrow("有效");
  });
  it("公共资产编辑保存新版本，不改变原图或已有项目副本", () => {
    let state = fixture();
    state = collectAsset(
      state,
      state.projects[0].id,
      state.projects[0].assets[0].id,
    );
    const source = state.sharedAssets![0];
    state = reuseAsset(state, source.id, state.projects[1].id);
    const projects = state.projects;
    const edited = {
      ...source,
      id: "edited",
      url: "data:image/png;base64,edited",
    };
    const next = saveSharedAssetVersion(state, source.id, edited);
    expect(next.projects).toBe(projects);
    expect(next.sharedAssets![0]).toBe(source);
    expect(next.sharedAssets![1]).toMatchObject({
      parentId: source.id,
      version: 2,
      url: edited.url,
    });
    expect(next.sharedAssets![1].layers).not.toBe(source.layers);
    expect(saveSharedAssetVersion(next, source.id, edited)).toBe(next);
    const archived = manageSharedAsset(state, source.id, "archive");
    expect(saveSharedAssetVersion(archived, source.id, edited)).toBe(archived);
    const restored = recoverState(JSON.parse(JSON.stringify(next)));
    expect(restored.sharedAssets).toEqual(next.sharedAssets);
  });
  it("素材重命名同步画布名称，公共副本保持独立，回收站不可改名", () => {
    const state = fixture(),
      project = state.projects[0],
      asset = project.assets[0];
    project.nodes = [
      {
        id: "node",
        position: { x: 0, y: 0 },
        data: { kind: "image", label: asset.name, assetId: asset.id },
      },
    ];
    const collected = collectAsset(state, project.id, asset.id),
      shared = collected.sharedAssets![0];
    const renamed = renameProjectAsset(project, asset.id, "  新素材  ");
    expect(renamed.assets[0].name).toBe("新素材");
    expect(renamed.nodes[0].data.label).toBe("新素材");
    expect(renamed.assets[0].url).toBe(asset.url);
    expect(collected.sharedAssets![0]).toBe(shared);
    const next = renameSharedAsset(collected, shared.id, "新资产");
    expect(next.projects).toBe(collected.projects);
    expect(next.sharedAssets![0].name).toBe("新资产");
    const deleted = manageSharedAsset(next, shared.id, "trash");
    expect(
      renameSharedAsset(deleted, shared.id, "不允许").sharedAssets![0].name,
    ).toBe("新资产");
    expect(renameProjectAsset(project, asset.id, "  ")).toBe(project);
  });
  it("兼容没有公共资产的旧数据，收藏保存独立快照", () => {
    const state = fixture(),
      source = state.projects[0],
      asset = source.assets[0];
    const saved = collectAsset(state, source.id, asset.id);
    const shared = saved.sharedAssets![0];
    expect(state.sharedAssets).toBeUndefined();
    expect(shared.id).not.toBe(asset.id);
    expect(shared.url).toBe(asset.url);
    expect(shared.sourceProjectName).toBe("Source");
    expect(shared.parentId).toBeUndefined();
    expect(shared.referenceAssetIds).toBeUndefined();
    shared.layers![0].text = "Changed";
    expect(asset.layers![0].text).toBe("Original");
  });
  it("重复收藏不会堆积，归档或回收后的收藏可以恢复", () => {
    const state = fixture(),
      source = state.projects[0],
      id = source.assets[0].id;
    let next = collectAsset(state, source.id, id);
    for (const action of ["archive", "trash"] as const) {
      next = manageSharedAsset(next, next.sharedAssets![0].id, action);
      next = collectAsset(next, source.id, id);
      expect(next.sharedAssets).toHaveLength(1);
      expect(next.sharedAssets![0].archivedAt).toBeUndefined();
      expect(next.sharedAssets![0].deletedAt).toBeUndefined();
    }
    expect(collectAsset(next, source.id, id).sharedAssets).toHaveLength(1);
  });
  it("跨模式添加只改变选中的目标项目，不带入版本关系", () => {
    const state = fixture(),
      [source, target] = state.projects;
    const collected = collectAsset(state, source.id, source.assets[0].id);
    const result = reuseAsset(
      collected,
      collected.sharedAssets![0].id,
      target.id,
    );
    expect(result.projects[0]).toBe(source);
    expect(result.projects[1].assets).toHaveLength(target.assets.length + 1);
    const copy = result.projects[1].assets.at(-1)!;
    expect(copy.id).not.toBe(collected.sharedAssets![0].id);
    expect(copy.parentId).toBeUndefined();
    expect(copy.origin).toBe("import");
    expect(result.activeProjectId).toBe(state.activeProjectId);
  });
  it("原项目彻底删除后公共资产仍可复用；删除公共资产不影响项目副本", () => {
    const state = fixture(),
      [source, target] = state.projects;
    let next = collectAsset(state, source.id, source.assets[0].id);
    const shared = next.sharedAssets![0];
    next = changeProjectLifecycle(
      changeProjectLifecycle(next, source.id, "trash"),
      source.id,
      "purge",
    );
    next = reuseAsset(next, shared.id, target.id);
    const copy = next.projects[0].assets.at(-1)!;
    next = manageSharedAsset(
      manageSharedAsset(next, shared.id, "trash"),
      shared.id,
      "purge",
    );
    expect(next.sharedAssets).toHaveLength(0);
    expect(next.projects[0].assets.at(-1)).toBe(copy);
    expect(copy.url).toBe(shared.url);
  });
  it("阻止复用归档资产、写入已删除项目及直接彻底删除", () => {
    const state = fixture(),
      [source, target] = state.projects;
    let next = collectAsset(state, source.id, source.assets[0].id);
    const id = next.sharedAssets![0].id;
    expect(() => manageSharedAsset(next, id, "purge")).toThrow("回收站");
    next = manageSharedAsset(next, id, "archive");
    expect(() => reuseAsset(next, id, target.id)).toThrow();
    next = manageSharedAsset(next, id, "restore");
    next = {
      ...next,
      projects: next.projects.map((p) =>
        p.id === target.id ? { ...p, deletedAt: "2026-11-04" } : p,
      ),
    };
    expect(() => reuseAsset(next, id, target.id)).toThrow();
    source.assets[0].archivedAt = "2026-11-04";
    expect(() => collectAsset(state, source.id, source.assets[0].id)).toThrow();
  });
  it("直接导入与重启恢复保留公共资产和生命周期状态", () => {
    const state = fixture();
    let next = addSharedAssets(state, [state.projects[0].assets[0]]);
    next = manageSharedAsset(next, next.sharedAssets![0].id, "trash");
    const recovered = normalizeProjectModes(
      recoverState(JSON.parse(JSON.stringify(next))),
    );
    expect(recovered.sharedAssets).toEqual(next.sharedAssets);
  });
});
