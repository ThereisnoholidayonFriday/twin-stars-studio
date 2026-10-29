import type { Asset, DesignSet, Project, Task } from "./types";
import { uid } from "./utils";
export const designDirections = [
  { id: "D1", name: "静谧的日常", description: "自然光 · 材质 · 留白" },
  { id: "D2", name: "结构的表达", description: "产品特写 · 几何 · 秩序" },
  { id: "D3", name: "空间里的主角", description: "场景 · 空间 · 光影" },
];
export function selectedDirections(project: Project): string[] {
  return (
    project.selectedDirections ??
    (project.selectedDirection ? [project.selectedDirection] : [])
  );
}
export function projectSets(project: Project): DesignSet[] {
  return (
    project.designSets ??
    selectedDirections(project).map((directionId) => ({
      id: `set-${project.id}-${directionId}`,
      directionId,
      name: "套图 1",
      assetIds: [],
      styleConfirmed: false,
    }))
  );
}
export function selectDirections(
  project: Project,
  ids: string[],
): Partial<Project> {
  const sets = projectSets(project);
  for (const directionId of ids)
    if (!sets.some((set) => set.directionId === directionId))
      sets.push({
        id: uid("set"),
        directionId,
        name: "套图 1",
        assetIds: [],
        styleConfirmed: false,
      });
  return {
    selectedDirections: ids,
    selectedDirection: ids[0] ?? null,
    designSets: sets,
  };
}
export function queueDesignSet(project: Project, setId: string): Task[] {
  const set = projectSets(project).find((set) => set.id === setId);
  if (
    !set?.styleConfirmed ||
    !set.sampleAssetId ||
    !project.assets.some((a) => a.id === set.sampleAssetId)
  )
    throw new Error("请先选择样图并确认这套图的风格");
  if (
    !project.requirements.length ||
    project.requirements.some((r) => !r.confirmed)
  )
    throw new Error("请先在资料与需求中添加并确认逐图需求");
  const existing = project.tasks.filter((task) => task.designSetId === setId);
  if (existing.length) return project.tasks;
  return [
    ...project.tasks,
    ...project.requirements.map((req) => ({
      id: uid("task"),
      name: req.title,
      directionId: set.directionId,
      designSetId: set.id,
      inputAssetId: set.sampleAssetId,
      status: "queued" as const,
      progress: 0,
      attempts: 1,
    })),
  ];
}
export function setTaskStatus(
  tasks: Task[],
  setId: string,
  status: "paused" | "queued",
): Task[] {
  return tasks.map((task) =>
    task.designSetId === setId &&
    ["queued", "running", "paused"].includes(task.status)
      ? { ...task, status }
      : task,
  );
}
/** Local preview queue: copies the chosen sample and never claims model generation. */
export function tickDesignQueue(project: Project): Partial<Project> | null {
  const task = project.tasks.find(
    (task) => task.designSetId && ["running", "queued"].includes(task.status),
  );
  if (!task) return null;
  const set = projectSets(project).find((set) => set.id === task.designSetId);
  const sample = project.assets.find(
    (asset) => asset.id === (task.inputAssetId ?? set?.sampleAssetId),
  );
  if (!set || !sample)
    return {
      tasks: project.tasks.map((t) =>
        t.id === task.id
          ? { ...t, status: "failed", error: "样图不存在，请重新选择样图" }
          : t,
      ),
    };
  const progress = Math.min(100, task.progress + 25);
  const asset: Asset | undefined =
    progress === 100
      ? {
          ...sample,
          id: uid("asset"),
          parentId: sample.id,
          name: `${set.name} · ${task.name} · 演示`,
          origin: "workbench",
          status: "draft",
          version: sample.version + 1,
          createdAt: new Date().toISOString(),
          prompt: "演示队列复制所选样图，未调用图像模型。",
        }
      : undefined;
  return {
    tasks: project.tasks.map((t) =>
      t.id === task.id
        ? {
            ...t,
            progress,
            status: asset ? "completed" : "running",
            ...(asset ? { assetId: asset.id } : {}),
          }
        : t,
    ),
    ...(asset
      ? {
          assets: [...project.assets, asset],
          designSets: projectSets(project).map((s) =>
            s.id === set.id ? { ...s, assetIds: [...s.assetIds, asset.id] } : s,
          ),
        }
      : {}),
  };
}
export function editedSetVersion(
  sets: DesignSet[] | undefined,
  parentId: string,
  assetId: string,
): DesignSet[] | undefined {
  return sets?.map((set) =>
    set.sampleAssetId === parentId
      ? { ...set, sampleAssetId: assetId, styleConfirmed: false }
      : set.assetIds.includes(parentId)
        ? { ...set, assetIds: [...set.assetIds, assetId] }
        : set,
  );
}
