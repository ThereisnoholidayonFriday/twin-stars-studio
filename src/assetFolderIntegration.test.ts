import { describe, expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import { callAssetFolder } from "./assetFolderIntegration";
import {
  addCanvas,
  canvasProject,
  normalizeProject,
  patchCanvas,
} from "./projectCanvases";
import { createProjectExport, validateImportedProject } from "./utils";
import type { DocumentAsset, SharedAsset } from "./types";
import { rootConversationId } from "./projectConversations";
import { updateAssetFolder } from './assetLibrary';

function fixture() {
  const state = initialState();
  const project = addCanvas(
    normalizeProject(makeProject("资产调用测试", "fine")),
    "child",
    "子画布",
  );
  project.cover = "/images/chair.jpg";
  project.assets = [];
  project.nodes = [];
  project.edges = [];
  project.canvases![0].nodes = [];
  project.canvases![0].edges = [];
  state.projects = [project];
  state.assetFolders = [
    { id: "root", name: "产品" },
    { id: "sub", name: "细节", parentId: "root" },
  ];
  const asset: SharedAsset = {
    id: "a",
    name: "产品图",
    url: "/images/chair.jpg",
    width: 600,
    height: 450,
    version: 1,
    status: "source",
    origin: "import",
    createdAt: new Date().toISOString(),
    folderId: "sub",
  };
  state.sharedAssets = [asset];
  return { state, project };
}
describe("whole folder calls", () => {
  it("keeps Chat references independent and reuses existing copies", () => {
    const { state, project } = fixture();
    const first = callAssetFolder(state, "root", {
      projectId: project.id,
      mode: "workbench",
    });
    expect(first.assets).toHaveLength(1);
    expect(first.assets[0].id).not.toBe("a");
    expect(first.state.projects[0].nodes).toEqual([]);
    expect(
      callAssetFolder(first.state, "root", {
        projectId: project.id,
        mode: "workbench",
      }).assets[0].id,
    ).toBe(first.assets[0].id);
  });
  it("adds a usable group only to the selected canvas and refreshes without duplicates", () => {
    const { state, project } = fixture();
    const target = {
      projectId: project.id,
      mode: "canvas" as const,
      canvasId: "child",
    };
    const first = callAssetFolder(state, "root", target);
    expect(first.state.projects[0].nodes).toHaveLength(0);
    const nodes = canvasProject(first.state.projects[0], "child").nodes;
    expect(nodes).toHaveLength(2);
    expect(nodes[1].parentId).toBe(nodes[0].id);
    expect(
      callAssetFolder(first.state, "root", target).state.projects[0]
        .canvases![1].nodes,
    ).toHaveLength(2);
  });
  it("detaches local font/logo bindings on portable exports and accepts blank layers", () => {
    const { project } = fixture();
    const doc: DocumentAsset = {
      id: "font",
      name: "brand.otf",
      type: "font/otf",
      size: 12,
      status: "attached",
      storageKey: "local-key",
    };
    project.brandFontDocuments = [doc];
    project.brandLogoDocuments = [{ ...doc, id: "logo", name: "mark.ai" }];
    project.linkedAssetFolderIds = ["root"];
    project.assets = [
      {
        ...makeProject("空白图层导出", "quick", true).assets[0],
        sharedAssetId: "source-library-asset",
        layers: [
          {
            id: "blank",
            type: "blank",
            name: "空白图层",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            visible: true,
          },
        ],
      },
    ];
    const exported = createProjectExport(project);
    expect(exported.project.brandFontDocuments![0].storageKey).toBeUndefined();
    expect(exported.project.brandLogoDocuments![0].storageKey).toBeUndefined();
    expect(exported.project.linkedAssetFolderIds).toBeUndefined();
    const imported = validateImportedProject(exported);
    expect(imported.brandFontDocuments![0].name).toBe("brand.otf");
    expect(imported.assets[0].layers![0].type).toBe("blank");
    expect(imported.assets[0].sharedAssetId).toBeUndefined();
    expect(exported.project.assets[0].sharedAssetId).toBe("source-library-asset");
    expect(() =>
      validateImportedProject({
        ...exported,
        project: {
          ...exported.project,
          brandSummary: {
            modelId: "model",
            generatedAt: "not-a-date",
            sourceDocumentIds: ["font"],
            warnings: [],
          },
        },
      }),
    ).toThrow();
  });
  it("refills a removed middle member without stacking on another image and preserves resized dimensions", () => {
    const { state, project } = fixture();
    const original = state.sharedAssets![0];
    state.sharedAssets!.push(
      { ...original, id: "b" },
      { ...original, id: "c" },
    );
    const target = {
      projectId: project.id,
      mode: "canvas" as const,
      canvasId: "child",
    };
    const first = callAssetFolder(state, "root", target);
    const nodes = canvasProject(first.state.projects[0], "child").nodes;
    const resized = {
      ...nodes[1],
      width: 760,
      height: 500,
      style: { width: 760, height: 500 },
    };
    first.state.projects[0] = patchCanvas(first.state.projects[0], "child", {
      nodes: [nodes[0], resized, nodes[3]],
    });
    const second = callAssetFolder(first.state, "root", target);
    const children = canvasProject(
      second.state.projects[0],
      "child",
    ).nodes.filter((node) => node.parentId === "asset-folder-root");
    expect(children).toHaveLength(3);
    expect(children.find((node) => node.id === resized.id)?.style).toEqual(
      resized.style,
    );
    const sorted = [...children].sort((a, b) => a.position.x - b.position.x);
    for (let index = 1; index < sorted.length; index++)
      expect(sorted[index].position.x).toBeGreaterThan(
        sorted[index - 1].position.x + (sorted[index - 1].width || 420),
      );
  });
  it("inserts different folders without covering existing groups in the same viewport", () => {
    const { state, project } = fixture();
    state.assetFolders!.push({ id: "other", name: "第二个文件夹" });
    state.sharedAssets!.push({
      ...state.sharedAssets![0],
      id: "b",
      folderId: "other",
    });
    const target = {
      projectId: project.id,
      mode: "canvas" as const,
      canvasId: "child",
    };
    const first = callAssetFolder(state, "root", target);
    const second = callAssetFolder(first.state, "other", target);
    const groups = canvasProject(
      second.state.projects[0],
      "child",
    ).nodes.filter((node) => node.data.kind === "group");
    expect(groups).toHaveLength(2);
    expect(groups[1].position.x).toBeGreaterThan(
      groups[0].position.x + Number(groups[0].style!.width),
    );
  });
  it("expands a recalled collapsed group and unhides its old and new members", () => {
    const { state, project } = fixture();
    const target = {
      projectId: project.id,
      mode: "canvas" as const,
      canvasId: "child",
    };
    const first = callAssetFolder(state, "root", target);
    const nodes = canvasProject(first.state.projects[0], "child").nodes;
    first.state.projects[0] = patchCanvas(first.state.projects[0], "child", {
      nodes: nodes.map((node) =>
        node.data.kind === "group"
          ? {
              ...node,
              data: {
                ...node.data,
                collapsed: true,
                expandedWidth: node.style?.width,
                expandedHeight: node.style?.height,
              },
              style: { width: 280, height: 78 },
            }
          : { ...node, hidden: true },
      ),
    });
    const repeated = callAssetFolder(first.state, "root", target);
    expect(
      canvasProject(repeated.state.projects[0], "child").nodes.every(
        (node) => !node.hidden && !node.data.collapsed,
      ),
    ).toBe(true);
    first.state.sharedAssets!.push({ ...state.sharedAssets![0], id: "new" });
    const unchanged = callAssetFolder(first.state, 'root', target);
    expect(canvasProject(unchanged.state.projects[0], 'child').nodes).toHaveLength(2);
    const refreshed = callAssetFolder(updateAssetFolder(first.state, 'root', project.id), "root", target);
    const result = canvasProject(refreshed.state.projects[0], "child").nodes;
    expect(result).toHaveLength(3);
    expect(result.every((node) => !node.hidden && !node.data.collapsed)).toBe(
      true,
    );
    expect(Number(result[0].style!.height)).toBeGreaterThan(78);
  });
  it("rejects an unavailable explicit canvas without falling back to the active root", () => {
    const { state, project } = fixture();
    project.canvases![1].archivedAt = new Date().toISOString();
    for (const canvasId of ["child", "missing"])
      expect(() =>
        callAssetFolder(state, "root", {
          projectId: project.id,
          mode: "canvas",
          canvasId,
        }),
      ).toThrow("目标画布已不可用");
    expect(state.projects[0].assets).toEqual([]);
    expect(state.projects[0].nodes).toEqual([]);
  });
  it("rejects unavailable explicit Chat targets without importing into another conversation", () => {
    const { state, project } = fixture();
    project.conversations = [
      {
        id: "archived-chat",
        name: "已归档",
        messages: [],
        archivedAt: new Date().toISOString(),
      },
      { id: "active-chat", name: "使用中", messages: [] },
    ];
    const target = { projectId: project.id, mode: "workbench" as const };
    for (const conversationId of ["archived-chat", "missing-chat"])
      expect(() =>
        callAssetFolder(state, "root", { ...target, conversationId }),
      ).toThrow("目标对话已不可用");
    project.rootConversationState = { archivedAt: new Date().toISOString() };
    expect(() =>
      callAssetFolder(state, "root", {
        ...target,
        conversationId: rootConversationId(project),
      }),
    ).toThrow("目标对话已不可用");
    project.rootConversationState = undefined;
    project.kind = "canvas";
    expect(() =>
      callAssetFolder(state, "root", {
        ...target,
        conversationId: rootConversationId(project),
      }),
    ).toThrow("目标对话已不可用");
    expect(state.projects[0].assets).toEqual([]);
    expect(
      callAssetFolder(state, "root", {
        ...target,
        conversationId: "active-chat",
      }).assets,
    ).toHaveLength(1);
  });
});
