import { expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import { addSharedAssets, saveSharedAssetVersion } from "./assetLibrary";
import {
  assetFolderPath,
  folderContains,
  organizeAssets,
  removeAssetGroup,
  saveAssetGroup,
} from "./assetOrganization";
it("organizes existing assets and new versions without mutating project copies", () => {
  let s = initialState();
  const project = makeProject("样图", "quick", true);
  s = { ...s, projects: [project] };
  s = addSharedAssets(s, project.assets);
  s = saveAssetGroup(s, "folder", "产品", "f");
  s = saveAssetGroup(s, "folder", "椅子", "child", "f");
  s = saveAssetGroup(s, "category", "白底图", "c");
  s = organizeAssets(s, [project.assets[0].id], {
    folderId: "child",
    categoryId: "c",
  });
  expect(assetFolderPath(s, "child")).toBe("产品 / 椅子");
  expect(folderContains(s, "f", "child")).toBe(true);
  expect(s.projects[0]).toBe(project);
  expect(project.assets[0]).not.toHaveProperty("folderId");
  s = saveSharedAssetVersion(s, project.assets[0].id, {
    ...project.assets[0],
    id: "edit",
  });
  expect(s.sharedAssets?.at(-1)).toMatchObject({
    folderId: "child",
    categoryId: "c",
  });
  s = saveAssetGroup(s, "folder", "家具", "f");
  expect(assetFolderPath(s, "child")).toBe("家具 / 椅子");
  const before = s.sharedAssets?.map((a) => a.url);
  s = removeAssetGroup(s, "folder", "child");
  expect(s.sharedAssets?.[0].folderId).toBe("f");
  s = removeAssetGroup(s, "category", "c");
  expect(s.sharedAssets?.[0].categoryId).toBeUndefined();
  expect(s.sharedAssets?.map((a) => a.url)).toEqual(before);
});
it("rejects duplicate siblings, cycles and missing destinations", () => {
  let s = saveAssetGroup(initialState(), "folder", "产品", "f");
  s = saveAssetGroup(s, "folder", "产品", "child", "f");
  expect(() => saveAssetGroup(s, "folder", "产品", "duplicate")).toThrow(
    "已有",
  );
  expect(() => saveAssetGroup(s, "folder", "循环", "f", "child")).toThrow(
    "自身",
  );
  expect(() => organizeAssets(s, [], { folderId: "missing" })).toThrow(
    "不存在",
  );
  expect(() => saveAssetGroup(s, "category", "  ")).toThrow("请输入");
});
