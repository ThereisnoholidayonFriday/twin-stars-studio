import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  activeModeProject,
  activateProjectMode,
  createProjectCopy,
  normalizeProjectModes,
  openModeProject,
  resolveProjectMode,
} from "./projectMode";

describe("project mode ownership", () => {
  it("migrates legacy quick projects to canvas and set/fine projects to workbench", () => {
    expect(resolveProjectMode({ category: "quick" })).toBe("canvas");
    expect(resolveProjectMode({ category: "set" })).toBe("workbench");
    expect(resolveProjectMode({ category: "fine" })).toBe("workbench");
    expect(resolveProjectMode({ mode: "workbench", category: "quick" })).toBe(
      "workbench",
    );
  });
  it("restores each mode's last project and never falls back to the other mode", () => {
    const a = makeProject("工作台 A", "set", false);
    const b = makeProject("工作台 B", "fine", false);
    const c = makeProject("画布", "quick", false);
    const state = normalizeProjectModes({
      ...initialState(),
      projects: [a, b, c],
      activeProjectId: a.id,
      activeMode: "workbench",
    });
    const opened = openModeProject(state, b.id);
    const canvas = activateProjectMode(opened, "canvas");
    expect(activeModeProject(canvas)?.id).toBe(c.id);
    expect(
      activeModeProject(activateProjectMode(canvas, "workbench"))?.id,
    ).toBe(b.id);
    const empty = activateProjectMode(
      { ...opened, projects: [a, b] },
      "canvas",
    );
    expect(empty.activeProjectId).toBe("");
    expect(activeModeProject(empty)).toBeUndefined();
  });
  it("repairs a legacy canvas view on a workbench-owned project", () => {
    const p = makeProject("精细制作", "fine", false);
    const state = normalizeProjectModes({
      ...initialState(),
      projects: [p],
      activeProjectId: p.id,
      view: "canvas",
      activeMode: undefined,
    });
    expect(state.view).toBe("workbench");
    expect(state.projects[0].mode).toBe("workbench");
  });
});

describe("mode conversion copies", () => {
  it("copies materials, requirements, documents and brand without mutating source or carrying approval/running state", () => {
    const source = makeProject("套图", "set", true);
    source.stage = "complete";
    source.optionsConfirmed = source.outlineConfirmed = true;
    source.selectedDirection = "D2";
    source.tasks = [
      {
        id: "task",
        name: "生成",
        status: "running",
        progress: 42,
        attempts: 2,
      },
    ];
    source.documents = [
      {
        id: "doc",
        name: "图需.pdf",
        type: "pdf",
        size: 10,
        status: "attached",
        storageKey: "blob-doc",
      },
    ];
    source.brandDocuments = [{ ...source.documents[0], id: "brand-doc" }];
    source.brandGuidance = {
      fonts: "黑体",
      layout: "留白",
      icons: "线性",
      colors: "暖灰",
    };
    source.assets[0].status = "approved";
    source.assets[1].parentId = source.assets[0].id;
    source.requirements[0].confirmed = true;
    const original = structuredClone(source);
    let count = 0;
    const copy = createProjectCopy(source, "canvas", {
      idFactory: (prefix) => `${prefix}-${++count}`,
      timestamp: "2026-10-26T10:00:00.000Z",
    });
    expect(source).toEqual(original);
    expect(copy.id).not.toBe(source.id);
    expect(copy.mode).toBe("canvas");
    expect(copy.sourceProjectId).toBe(source.id);
    expect(copy.assets[0].id).not.toBe(source.assets[0].id);
    expect(copy.assets[0].status).toBe("pending");
    expect(copy.assets[1].parentId).toBe(copy.assets[0].id);
    expect(copy.documents[0].storageKey).toBe("blob-doc");
    expect(copy.brandGuidance).toEqual(source.brandGuidance);
    expect(copy.brandDocuments?.[0].id).not.toBe(source.brandDocuments[0].id);
    expect(copy.stage).toBe("intake");
    expect(copy.tasks).toEqual([]);
    expect(copy.messages).toEqual([]);
    expect(
      copy.requirements.every((requirement) => !requirement.confirmed),
    ).toBe(true);
    expect(copy.optionsConfirmed || copy.outlineConfirmed).toBe(false);
    expect(copy.selectedDirection).toBeNull();
    expect(copy.nodes).toHaveLength(copy.assets.length);
    expect(copy.nodes[0].data.assetId).toBe(copy.assets[0].id);
    copy.brandGuidance!.fonts = "改动";
    copy.requirements[0].copy = "改动";
    expect(source).toEqual(original);
  });
  it("creates a clean workbench copy from canvas without transferring its execution graph", () => {
    const source = makeProject("画布", "quick", true);
    const copy = createProjectCopy(source, "workbench");
    expect(copy.mode).toBe("workbench");
    expect(copy.category).toBe("set");
    expect(copy.assets).toHaveLength(source.assets.length);
    expect(copy.nodes).toEqual([]);
    expect(copy.edges).toEqual([]);
    expect(copy.sourceProjectId).toBe(source.id);
  });
});
