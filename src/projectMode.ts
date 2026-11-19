import { normalizeProject, projectSupports } from './projectCanvases';
import { isActiveItem } from "./lifecycle";
import type { Project, StudioState } from "./types";
import { remapBrandSummary } from "./brandProvenance";
import { now, uid } from "./utils";

export type ProjectMode = "workbench" | "canvas";

export const projectModeNames: Record<ProjectMode, string> = {
  workbench: "ChatStars",
  canvas: "Infinite Canvas",
};

/** Legacy projects receive a deterministic mode; a view never changes ownership. */
export function resolveProjectMode(
  project: Pick<Project, "mode" | "category">,
): ProjectMode {
  return project.mode === "canvas" || project.mode === "workbench"
    ? project.mode
    : project.category === "quick"
      ? "canvas"
      : "workbench";
}

export function currentProjectMode(state: StudioState): ProjectMode {
  if (state.activeMode === "canvas" || state.activeMode === "workbench")
    return state.activeMode;
  const active = state.projects.find((p) => p.id === state.activeProjectId);
  return active
    ? resolveProjectMode(active)
    : state.view === "canvas"
      ? "canvas"
      : "workbench";
}

export function activeModeProject(state: StudioState): Project | undefined {
  const mode = currentProjectMode(state);
  return state.projects.find(
    (p) =>
      isActiveItem(p) &&
      p.id === state.activeProjectId &&
      projectSupports(p, mode),
  );
}

export function activateProjectMode(
  state: StudioState,
  mode: ProjectMode,
): StudioState {
  const current = activeModeProject(state);
  const remembered = { ...state.lastProjectByMode };
  if (current) remembered[currentProjectMode(state)] = current.id;
  const project =
    state.projects.find(
      (p) =>
        isActiveItem(p) &&
        p.id === (current && projectSupports(current, mode) ? current.id : remembered[mode]) &&
        projectSupports(p, mode),
    ) ??
    state.projects.find(
      (p) => isActiveItem(p) && projectSupports(p, mode),
    );
  if (project) remembered[mode] = project.id;
  else delete remembered[mode];
  return {
    ...state,
    activeMode: mode,
    activeProjectId: project?.id ?? "",
    view: mode,
    lastProjectByMode: remembered,
  };
}

export function openModeProject(
  state: StudioState,
  projectId: string,
): StudioState {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project || !isActiveItem(project)) return state;
  const preferred = resolveProjectMode(project);
  const mode = projectSupports(project, preferred) ? preferred : preferred === 'canvas' ? 'workbench' : 'canvas';
  const current = activeModeProject(state);
  return {
    ...state,
    activeMode: mode,
    activeProjectId: project.id,
    view: projectSupports(project, mode) ? mode : 'home',
    lastProjectByMode: {
      ...state.lastProjectByMode,
      ...(current ? { [currentProjectMode(state)]: current.id } : {}),
      [mode]: project.id,
    },
  };
}

export function normalizeProjectModes(state: StudioState): StudioState {
  const normalized = {
    ...state,
    projects: state.projects.map((p) => normalizeProject({ ...p, mode: resolveProjectMode(p) })),
  };
  const mode = currentProjectMode(normalized);
  const active = activeModeProject(normalized);
  const remembered = {
    ...normalized.lastProjectByMode,
    ...(active ? { [mode]: active.id } : {}),
  };
  const next = activateProjectMode(
    { ...normalized, lastProjectByMode: remembered },
    mode,
  );
  return {
    ...next,
    view:
      state.view === "canvas" || state.view === "workbench" ? mode : state.view,
  };
}

/** A conversion starts a new project. Execution and approval state is never inherited. */
export function createProjectCopy(
  source: Project,
  mode: ProjectMode,
  options: { idFactory?: (prefix: string) => string; timestamp?: string } = {},
): Project {
  const id = options.idFactory ?? uid;
  const timestamp = options.timestamp ?? now();
  const copy = structuredClone(source);
  delete copy.canvases; delete copy.activeCanvasId; delete copy.projectSchema; delete copy.kind;
  delete copy.maxWorkflow;
  delete copy.skillRunId;
  delete copy.entryRequest;
  delete copy.productionReviews;
  delete copy.selectedWorkKey;
  delete copy.selectedCandidateByWork;
  delete copy.productionBlocks;
  copy.workspaceSection = 'conversation';
  if (mode === "canvas") delete copy.skillBinding;
  delete copy.archivedAt;
  delete copy.deletedAt;
  delete copy.pinnedAt;
  delete copy.rootConversationState;
  delete copy.autoRunPaused;
  // A deliberate copy carries explicit requirements, never another project's conversation/tool state.
  if (copy.memory)
    copy.memory.entries = copy.memory.entries.filter((e) => !e.source);
  delete copy.folderMemories;
  delete copy.linkedFolders;
  delete copy.linkedFolder;
  delete copy.canvasChat;
  delete copy.conversations;
  delete copy.activeConversationId;
  const assetIds = new Map(copy.assets.map((a) => [a.id, id("asset")]));
  copy.assets = copy.assets.map((asset) => ({
    ...asset,
    productionBinding: undefined,
    id: assetIds.get(asset.id)!,
    parentId: asset.parentId ? assetIds.get(asset.parentId) : undefined,
    status: asset.status === "source" ? "source" : "pending",
  }));
  copy.assetFolderReferences = copy.assetFolderReferences?.map(reference => ({
    ...reference,
    id: id("folder-reference"),
    members: reference.members.flatMap(member => {
      const projectAssetId = assetIds.get(member.projectAssetId);
      return projectAssetId ? [{ ...member, projectAssetId }] : [];
    }),
  }));
  const setIds = new Map(
    (copy.designSets ?? []).map((set) => [set.id, id("set")]),
  );
  copy.designSets = copy.designSets?.map((set) => ({
    ...set,
    id: setIds.get(set.id)!,
    assetIds: set.assetIds
      .map((a) => assetIds.get(a))
      .filter((a): a is string => !!a),
    sampleAssetId: set.sampleAssetId
      ? assetIds.get(set.sampleAssetId)
      : undefined,
    styleConfirmed: false,
  }));
  copy.researchAssetIds = copy.researchAssetIds
    ?.map((a) => assetIds.get(a))
    .filter((a): a is string => !!a);
  copy.researchDocuments = copy.researchDocuments?.map((doc) => ({
    ...doc,
    id: id("document"),
  }));
  copy.linkedWorkbenchId =
    resolveProjectMode(source) === "workbench"
      ? source.id
      : source.linkedWorkbenchId;
  copy.documents = copy.documents.map((doc) => ({
    ...doc,
    id: id("document"),
  }));
  copy.brandDocuments = copy.brandDocuments?.map((doc) => ({
    ...doc,
    id: id("brand-document"),
  }));
  copy.brandFontDocuments = copy.brandFontDocuments?.map(doc => ({ ...doc, id: id("brand-font") }));
  copy.brandLogoDocuments = copy.brandLogoDocuments?.map(doc => ({ ...doc, id: id("brand-logo") }));
  if (copy.brandSummary) copy.brandSummary = remapBrandSummary(copy.brandSummary, source.brandDocuments || [], copy.brandDocuments || []);
  const documentIds = new Map<string, string>();
  for (const key of ['documents', 'researchDocuments', 'brandDocuments', 'brandFontDocuments', 'brandLogoDocuments'] as const) {
    (source[key] || []).forEach((doc, index) => { const replacement = copy[key]?.[index]; if (replacement) documentIds.set(doc.id, replacement.id); });
  }
  copy.requirements = copy.requirements.map((requirement) => ({
    ...requirement,
    id: id("requirement"),
    sources: requirement.sources?.map(reference => ({ ...reference, documentId: documentIds.get(reference.documentId) || reference.documentId })),
    confirmed: false,
  }));
  copy.id = id("project");
  copy.mode = mode;
  copy.sourceProjectId = source.id;
  copy.name = `${source.name} · ${mode === "canvas" ? "画布" : "工作台"}副本`;
  copy.subtitle = `从${projectModeNames[resolveProjectMode(source)]}复制 · 独立项目`;
  copy.category =
    mode === "canvas" ? "quick" : source.category === "fine" ? "fine" : "set";
  copy.updatedAt = timestamp;
  copy.stage =
    mode === "workbench" && source.linkedWorkbenchId ? "samples" : "intake";
  copy.messages = [];
  delete copy.composerSession; delete copy.canvasUndo;
  copy.tasks = [];
  copy.optionsConfirmed = false;
  copy.outlineConfirmed = false;
  copy.selectedDirection = null;
  copy.selectedDirections =
    source.selectedDirections ??
    (source.selectedDirection ? [source.selectedDirection] : []);
  copy.edges = [];
  copy.nodes =
    mode === "canvas"
      ? copy.assets.filter(isActiveItem).map((asset, index) => ({
          id: id("node"),
          type: "studio",
          position: {
            x: 120 + (index % 4) * 340,
            y: 100 + Math.floor(index / 4) * 360,
          },
          data: {
            kind: "image",
            label: asset.name,
            assetId: asset.id,
            url: asset.url,
            width: asset.width,
            height: asset.height,
            locked: true,
          },
        }))
      : [];
  delete copy.viewport;
  return copy;
}
