import type { Asset, Project, StudioState } from "./types";
import { projectHasLocalActivity } from "./projectActivity";

export type ItemStatus = "active" | "archived" | "deleted";
export type LifecycleAction = "archive" | "trash" | "restore" | "purge";
type ManagedItem = { archivedAt?: string; deletedAt?: string; purgedAt?: string };
export function itemStatus(item: ManagedItem): ItemStatus {
  return item.deletedAt || item.purgedAt ? "deleted" : item.archivedAt ? "archived" : "active";
}
export function isActiveItem(item: ManagedItem) {
  return itemStatus(item) === "active";
}
export function lifecyclePatch(
  action: Exclude<LifecycleAction, "purge">,
): ManagedItem {
  return action === "restore"
    ? { archivedAt: undefined, deletedAt: undefined }
    : action === "archive"
      ? { archivedAt: new Date().toISOString(), deletedAt: undefined }
      : { deletedAt: new Date().toISOString() };
}
export function projectIsBusy(project: Project) {
  return (
    projectHasLocalActivity(project.id) ||
    project.maxWorkflow?.status === "running" ||
    project.tasks.some(
      (task) => task.status === "running" || task.status === "queued",
    ) ||
    project.messages.some(
      (message) => message.delivery === "pending" && !message.deletedAt,
    )
  );
}
export function changeProjectLifecycle(
  state: StudioState,
  id: string,
  action: LifecycleAction,
): StudioState {
  const target = state.projects.find((project) => project.id === id);
  if (!target) return state;
  if (action === "purge" && !target.deletedAt)
    throw new Error("请先将项目移入回收站。");
  const projects =
    action === "purge"
      ? state.projects
          .filter((p) => p.id !== id)
          .map((p) => ({
            ...p,
            ...(p.sourceProjectId === id ? { sourceProjectId: undefined } : {}),
            ...(p.linkedWorkbenchId === id
              ? { linkedWorkbenchId: undefined }
              : {}),
          }))
      : state.projects.map((p) =>
          p.id === id
            ? {
                ...p,
                ...lifecyclePatch(action),
                autoRunPaused: true,
                tasks: p.tasks.map((task) =>
                  task.status === "running" || task.status === "queued"
                    ? { ...task, status: "paused" as const }
                    : task,
                ),
                messages: p.messages.map((message) =>
                  message.delivery === "pending"
                    ? { ...message, delivery: "failed" as const, errorDetail: "任务已随项目操作停止。" }
                    : message,
                ),
                updatedAt: new Date().toISOString(),
                // Restoring a project must never restart paid work automatically.
                ...(p.maxWorkflow
                  ? {
                      maxWorkflow: {
                        ...p.maxWorkflow,
                        enabled: false,
                        status:
                          p.maxWorkflow.status === "complete"
                            ? ("complete" as const)
                            : ("paused" as const),
                      },
                    }
                  : {}),
              }
            : p,
        );
  const modeOf = (p: Project) =>
    p.mode || (p.category === "quick" ? "canvas" : "workbench");
  const mode = state.activeMode || modeOf(target);
  const active =
    projects.find((p) => p.id === state.activeProjectId && isActiveItem(p)) ||
    projects.find((p) => modeOf(p) === mode && isActiveItem(p));
  const remembered = { ...state.lastProjectByMode };
  for (const key of ["canvas", "workbench"] as const) {
    const candidate =
      projects.find(
        (p) => p.id === remembered[key] && isActiveItem(p) && modeOf(p) === key,
      ) || projects.find((p) => isActiveItem(p) && modeOf(p) === key);
    if (candidate) remembered[key] = candidate.id;
    else delete remembered[key];
  }
  return {
    ...state,
    projects,
    activeProjectId: active?.id || "",
    lastProjectByMode: remembered,
    view:
      target.id === state.activeProjectId && action !== "restore"
        ? "home"
        : state.view,
  };
}

export function assetReferences(project: Project, id: string): string[] {
  const refs: string[] = [];
  if (
    project.nodes.some(
      (n) => n.data.assetId === id || n.data.primaryReferenceId === id,
    )
  )
    refs.push("画布节点");
  if (project.messages.some((m) => m.assetIds?.includes(id)))
    refs.push("聊天记录");
  if (
    project.assets.some(
      (a) =>
        a.id !== id && (a.parentId === id || a.referenceAssetIds?.includes(id)),
    )
  )
    refs.push("图片版本或参考关系");
  if (
    project.designSets?.some(
      (s) => s.sampleAssetId === id || s.assetIds.includes(id),
    )
  )
    refs.push("套图");
  if (project.tasks.some((t) => t.assetId === id || t.inputAssetId === id))
    refs.push("任务记录");
  if (
    project.maxWorkflow?.jobs.some(
      (j) => j.assetId === id || j.review?.assetId === id,
    ) ||
    project.maxWorkflow?.items?.some((i) => i.referenceIds.includes(id))
  )
    refs.push("Max 工作流");
  return refs;
}
export function changeAssetLifecycle(
  project: Project,
  id: string,
  action: LifecycleAction,
): Partial<Project> {
  const asset = project.assets.find((a) => a.id === id);
  if (!asset) return {};
  if (projectIsBusy(project))
    throw new Error("请先停止或暂停当前项目的任务，再管理素材。");
  if (action === "purge") {
    if (!asset.deletedAt) throw new Error("请先将素材移入回收站。");
    const references = assetReferences(project, id);
    if (references.length)
      throw new Error(
        `素材仍被${references.join("、")}引用，请保留在回收站，或先移除这些引用。`,
      );
    return {
      assets: project.assets.filter((a) => a.id !== id),
      researchAssetIds: project.researchAssetIds?.filter(
        (value) => value !== id,
      ),
    };
  }
  return {
    assets: project.assets.map((a) =>
      a.id === id ? { ...a, ...lifecyclePatch(action) } : a,
    ),
  };
}
export function activeAssets(project: Pick<Project, "assets">): Asset[] {
  return project.assets.filter(isActiveItem);
}
