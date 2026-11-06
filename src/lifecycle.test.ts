import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  activateProjectMode,
  activeModeProject,
  createProjectCopy,
  normalizeProjectModes,
  openModeProject,
} from "./projectMode";
import {
  activeAssets,
  assetReferences,
  changeAssetLifecycle,
  changeProjectLifecycle,
  isActiveItem,
  itemStatus,
  projectIsBusy,
} from "./lifecycle";
import { maxSourceAssets, newMaxWorkflow } from "./maxWorkflow";
import { recoverState, validateImportedProject } from "./utils";

function fixture() {
  const first = {
    ...makeProject("First", "quick", true),
    mode: "canvas" as const,
  };
  const second = {
    ...makeProject("Second", "quick", true),
    mode: "canvas" as const,
  };
  const workbench = {
    ...makeProject("Workbench", "set"),
    mode: "workbench" as const,
  };
  return {
    ...initialState(),
    projects: [first, second, workbench],
    activeMode: "canvas" as const,
    activeProjectId: first.id,
    lastProjectByMode: { canvas: first.id, workbench: workbench.id },
    view: "canvas" as const,
  };
}
describe("project lifecycle", () => {
  it("archives the active project and selects a live replacement without losing data", () => {
    const state = fixture();
    const [first, second] = state.projects;
    const next = changeProjectLifecycle(state, first.id, "archive");
    expect(itemStatus(next.projects[0])).toBe("archived");
    expect(next.projects[0].nodes).toBe(first.nodes);
    expect(next.activeProjectId).toBe(second.id);
    expect(next.lastProjectByMode?.canvas).toBe(second.id);
    expect(next.view).toBe("home");
    expect(state.projects[0].archivedAt).toBeUndefined();
  });
  it("never reopens archived/deleted projects from a remembered mode, direct open or reload", () => {
    const state = fixture();
    state.projects[0].archivedAt = new Date().toISOString();
    state.projects[1].deletedAt = new Date().toISOString();
    expect(activeModeProject(state)).toBeUndefined();
    expect(openModeProject(state, state.projects[0].id)).toBe(state);
    expect(activateProjectMode(state, "canvas").activeProjectId).toBe(state.projects[2].id);
    expect(normalizeProjectModes(state).activeProjectId).toBe(state.projects[2].id);
    expect(activateProjectMode(state, "workbench").activeProjectId).toBe(
      state.projects[2].id,
    );
  });
  it("restores from trash without automatically resuming paid work", () => {
    let state = fixture();
    const id = state.projects[0].id;
    state.projects[0].maxWorkflow = {
      ...newMaxWorkflow(state.projects[0]),
      status: "paused",
      enabled: true,
    };
    state = changeProjectLifecycle(state, id, "trash") as typeof state;
    const next = changeProjectLifecycle(state, id, "restore");
    expect(isActiveItem(next.projects[0])).toBe(true);
    expect(next.projects[0].maxWorkflow).toMatchObject({
      status: "paused",
      enabled: false,
    });
    expect(next.projects[0].autoRunPaused).toBe(true);
  });
  it("requires trash before purging and detaches links without deleting copies", () => {
    const state = fixture();
    const id = state.projects[0].id;
    state.projects[1].sourceProjectId = id;
    state.projects[2].linkedWorkbenchId = id;
    expect(() => changeProjectLifecycle(state, id, "purge")).toThrow("回收站");
    const next = changeProjectLifecycle(
      changeProjectLifecycle(state, id, "trash"),
      id,
      "purge",
    );
    expect(next.projects).toHaveLength(2);
    expect(next.projects[0].sourceProjectId).toBeUndefined();
    expect(next.projects[1].linkedWorkbenchId).toBeUndefined();
    expect(next.projects[0].assets).toBe(state.projects[1].assets);
  });
  it.each(["archive", "trash", "purge"] as const)(
    "allows %s while tasks are active and leaves retained tasks paused",
    (action) => {
      const state = fixture();
      state.projects[0].tasks = [
        {
          id: "task",
          name: "task",
          status: "running",
          attempts: 1,
          progress: 10,
        },
      ];
      if (action === 'purge') state.projects[0].deletedAt = new Date().toISOString();
      const next = changeProjectLifecycle(state, state.projects[0].id, action);
      const retained = next.projects.find(p => p.id === state.projects[0].id);
      if (action === 'purge') expect(retained).toBeUndefined();
      else {
        expect(retained?.tasks[0].status).toBe('paused');
        expect(retained?.autoRunPaused).toBe(true);
      }
    },
  );
  it("recovers interrupted conversations so stale pending messages do not prevent management forever", () => {
    const state = fixture();
    state.projects[0].messages = [
      {
        id: "m",
        text: "waiting",
        role: "assistant",
        time: "now",
        delivery: "pending",
      },
    ];
    expect(projectIsBusy(state.projects[0])).toBe(true);
    expect(projectIsBusy(recoverState(state).projects[0])).toBe(false);
  });
  it("copies and imports become visible while keeping trashed assets out of generated canvas nodes", () => {
    const p = fixture().projects[0];
    p.archivedAt = new Date().toISOString();
    p.assets[0].deletedAt = new Date().toISOString();
    const copy = createProjectCopy(p, "canvas");
    expect(isActiveItem(copy)).toBe(true);
    expect(copy.nodes).toHaveLength(1);
    const imported = validateImportedProject({
      format: "twin-stars-project",
      version: 1,
      project: p,
    });
    expect(isActiveItem(imported)).toBe(true);
    expect(imported.autoRunPaused).toBe(true);
    expect(imported.assets[0].deletedAt).toBe(p.assets[0].deletedAt);
  });
});
describe("asset lifecycle", () => {
  it("hides archived/trashed assets from new choices and automatic source selection, preserving references", () => {
    let p = fixture().projects[0];
    p.assets = p.assets.map((a) => ({ ...a, origin: "import" as const }));
    const id = p.assets[0].id;
    const url = p.assets[0].url;
    p = { ...p, ...changeAssetLifecycle(p, id, "archive") };
    expect(activeAssets(p)).toHaveLength(1);
    expect(maxSourceAssets(p)).toHaveLength(1);
    p = { ...p, ...changeAssetLifecycle(p, id, "trash") };
    expect(p.assets[0].url).toBe(url);
    p = { ...p, ...changeAssetLifecycle(p, id, "restore") };
    expect(activeAssets(p)).toHaveLength(2);
    expect(maxSourceAssets(p)).toHaveLength(2);
  });
  it("protects images referenced by history and purges only unused trashed records", () => {
    let p = fixture().projects[0];
    const id = p.assets[0].id;
    p = { ...p, ...changeAssetLifecycle(p, id, "trash") };
    p.messages = [
      {
        id: "m",
        role: "user",
        text: "image",
        time: "now",
        assetIds: [id],
        deletedAt: new Date().toISOString(),
      },
    ];
    expect(assetReferences(p, id)).toContain("聊天记录");
    expect(() => changeAssetLifecycle(p, id, "purge")).toThrow("引用");
    p.messages = [];
    p.nodes = [];
    p.tasks = [];
    p.designSets = [];
    expect(changeAssetLifecycle(p, id, "purge").assets).toHaveLength(1);
  });
  it("rejects malformed lifecycle metadata in imported files", () => {
    const p = fixture().projects[0];
    p.assets[0].deletedAt = "not a date";
    expect(() =>
      validateImportedProject({
        format: "twin-stars-project",
        version: 1,
        project: p,
      }),
    ).toThrow();
  });
});
