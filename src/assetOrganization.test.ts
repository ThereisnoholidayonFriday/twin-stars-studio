import { expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import { addSharedAssets, saveSharedAssetVersion } from "./assetLibrary";
import {
  assetFolderPath,
  folderContains,
  organizeAssets,
  removeAssetGroup,
  saveAssetGroup,
  assetCategoryId,
  assetFolderCategoryId,
  matchesAssetCategory,
  matchesAssetQuery,
  updateAssetTags,
  assetQueryMatches,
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
it("searches folder ancestry, categories and tags without requiring a filename match", () => {
  let s = initialState();
  s = saveAssetGroup(s, "category", "健康理疗", "health");
  s = saveAssetGroup(s, "folder", "红光垫", "red", undefined, "health");
  s = saveAssetGroup(s, "folder", "详情页", "detail", "red");
  const asset = {
    ...makeProject("Sample", "quick", true).assets[0],
    name: "image-001.png",
    folderId: "detail",
  };
  s = addSharedAssets(s, [asset]);
  s = updateAssetTags(s, [asset.id], ["柔软", "柔软", "  加热  "]);
  const tagged = s.sharedAssets![0];
  expect(tagged.tags).toEqual(["柔软", "加热"]);
  for (const query of [
    "红光",
    "详情",
    "健康",
    "柔软",
    "健康 加热",
    "IMAGE-001",
  ])
    expect(matchesAssetQuery(s, tagged, query), query).toBe(true);
  expect(matchesAssetQuery(s, tagged, "无匹配")).toBe(false);
  expect(assetQueryMatches(s, tagged, '健康 加热')).toEqual(['分类：健康理疗', '标签：柔软、加热']);
  expect(assetQueryMatches(s, tagged, '不存在')).toEqual([]);
  expect(assetFolderCategoryId(s, "detail")).toBe("health");
  expect(assetCategoryId(s, tagged)).toBe("health");
  expect(matchesAssetCategory(s, tagged, "__none")).toBe(false);
  expect(
    updateAssetTags(s, [asset.id], ["柔软"], "remove").sharedAssets![0].tags,
  ).toEqual(["加热"]);
});
it("moves a whole folder category with descendants and preserves old unclassified folders", () => {
  let s = initialState();
  s = saveAssetGroup(s, "category", "产品", "product");
  s = saveAssetGroup(s, "category", "广告", "ad");
  s = saveAssetGroup(s, "folder", "红光垫", "root", undefined, "product");
  s = saveAssetGroup(s, "folder", "细节", "child", "root");
  const asset = {
    ...makeProject("Sample", "quick", true).assets[0],
    folderId: "child",
  };
  s = addSharedAssets(s, [asset]);
  s = saveAssetGroup(s, "folder", "红光垫", "root", undefined, "ad");
  expect(assetCategoryId(s, s.sharedAssets![0])).toBe("ad");
  expect(assetFolderCategoryId(s, "child")).toBe("ad");
  s = organizeAssets(s, [asset.id], { categoryId: "product" });
  expect(s.sharedAssets![0]).toMatchObject({
    categoryId: "product",
    folderId: undefined,
  });
  s = organizeAssets(s, [asset.id], { folderId: "child" });
  expect(s.sharedAssets![0]).toMatchObject({
    categoryId: "ad",
    folderId: "child",
  });
  s = saveAssetGroup(s, "folder", "重命名", "root");
  expect(assetFolderCategoryId(s, "root")).toBe("ad");
  s = removeAssetGroup(s, "category", "ad");
  expect(assetCategoryId(s, s.sharedAssets![0])).toBeUndefined();
  expect(s.assetFolders).toHaveLength(2);
  expect(s.sharedAssets![0].url).toBe(asset.url);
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
