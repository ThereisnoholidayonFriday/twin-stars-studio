import { projectFolders } from "./projectResources";
import { makeProject } from "./data";
import type { Project, StudioState } from "./types";

function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) => !["id", "assetId", "createdAt", "updatedAt"].includes(key),
        )
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => [key, comparable(value)]),
    );
  return value;
}
/** Remove only exact untouched bundled projects. Customized projects are never discarded. */
export function isUntouchedSample(project: Project) {
  const definitions = [
    ["LOOM · 春日的松弛感", "set"],
    ["留白之间 · 产品精修", "fine"],
    ["一个舒适的角落", "quick"],
  ] as const;
  const definition = definitions.find(
    ([name, category]) =>
      project.name === name && project.category === category,
  );
  if (
    !definition ||
    project.maxWorkflow ||
    projectFolders(project).length ||
    project.designSets?.length ||
    project.participantModelIds?.length
  )
    return false;
  const expected = makeProject(definition[0], definition[1], true);
  const meaningful = (value: unknown) =>
    value !== undefined &&
    value !== null &&
    value !== "" &&
    value !== false &&
    (typeof value !== "object" || Object.keys(value).length > 0);
  if (
    Object.entries(project).some(
      ([key, value]) =>
        !(key in expected) &&
        !["mode", "autoRunPaused", "archivedAt", "deletedAt"].includes(key) &&
        meaningful(value),
    )
  )
    return false;
  if (definition[1] !== "set") expected.stage = "intake";
  if (definition[1] === "quick") expected.cover = "/images/interior.jpg";
  return Object.keys(expected)
    .filter((k) => !["id", "updatedAt"].includes(k))
    .every(
      (k) =>
        JSON.stringify(comparable(project[k as keyof Project])) ===
        JSON.stringify(comparable(expected[k as keyof Project])),
    );
}
export function releaseWorkspace(state: StudioState): StudioState {
  const projects = state.projects.filter((p) => !isUntouchedSample(p));
  const removedModelIds = new Set(
    state.models
      .filter(
        (m) =>
          m.status === "demo" &&
          !m.baseUrl.trim() &&
          ["demo-image", "demo-reasoning"].includes(m.id),
      )
      .map((m) => m.id),
  );
  const defaults = new Map([
    ["director", "星序"],
    ["strategy", "知予"],
    ["visual", "予白"],
    ["review", "明察"],
  ]);
  const personas = state.personas.filter(
    (p) => !(removedModelIds.has(p.modelId) && defaults.get(p.id) === p.name),
  );
  if (
    projects.length === state.projects.length &&
    !removedModelIds.size &&
    personas.length === state.personas.length
  )
    return state;
  return {
    ...state,
    projects,
    activeProjectId: projects.some((p) => p.id === state.activeProjectId)
      ? state.activeProjectId
      : projects[0]?.id || "",
    models: state.models.filter((m) => !removedModelIds.has(m.id)),
    personas,
  };
}
