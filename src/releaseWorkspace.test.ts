import { expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import { isUntouchedSample, releaseWorkspace } from "./releaseWorkspace";
it("starts with an empty production workspace and no fake services", () => {
  const state = initialState();
  expect(state.projects).toEqual([]);
  expect(state.models).toEqual([]);
  expect(state.personas).toEqual([]);
  expect(state.connectors).toEqual([]);
  const project = makeProject("真实项目");
  expect(project.assets).toEqual([]);
  expect(project.cover).toBe("");
  expect(JSON.stringify(project)).not.toMatch(/演示|示例|LOOM/);
});
it("removes only untouched built-in projects, retaining edits and imported material", () => {
  const sample = makeProject("LOOM · 春日的松弛感", "set", true);
  expect(isUntouchedSample(sample)).toBe(true);
  expect(
    isUntouchedSample({
      ...sample,
      brandDocuments: [
        {
          id: "brand",
          name: "真实品牌资料",
          type: "text/plain",
          size: 4,
          status: "parsed",
          content: "品牌要求",
        },
      ],
    }),
  ).toBe(false);
  const modified = { ...sample, id: "changed", brand: "用户品牌" };
  const imported = {
    ...sample,
    id: "imported",
    assets: [
      ...sample.assets,
      { ...sample.assets[0], id: "real", origin: "import" as const },
    ],
  };
  const state = {
    ...initialState(),
    projects: [sample, modified, imported],
    activeProjectId: sample.id,
  };
  const result = releaseWorkspace(state);
  expect(result.projects).toEqual([modified, imported]);
  expect(result.activeProjectId).toBe("changed");
  expect(releaseWorkspace(result)).toBe(result);
});
it("preserves custom API configurations and modified personas", () => {
  const demo = {
    id: "demo-image",
    name: "Studio Image",
    modelId: "demo-image",
    provider: "演示服务",
    baseUrl: "",
    status: "demo" as const,
    capabilities: ["image"],
    concurrency: 1,
  };
  const custom = {
    ...demo,
    id: "custom",
    name: "用户模型",
    baseUrl: "https://example.com/v1",
  };
  const state = { ...initialState(), models: [demo, custom] };
  expect(releaseWorkspace(state).models).toEqual([custom]);
});
