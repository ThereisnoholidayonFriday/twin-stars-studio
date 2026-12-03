import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  addSharedAssets,
  collectAsset,
  manageSharedAsset,
  reuseAsset,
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
