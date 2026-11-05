import type { ModelConfig, Project } from "./types";
import { modelIsImage } from "./modelApi";

/** Explicit membership wins, including an empty list. Legacy projects retain only saved choices. */
export function projectMemberIds(
  project: Pick<
    Project,
    "participantModelIds" | "activeChatModelId" | "generationModelId"
  > &
    Partial<Pick<Project, "nodes">>,
): string[] {
  return [
    ...new Set(
      project.participantModelIds ??
        [
          project.activeChatModelId,
          project.generationModelId,
          ...(project.nodes ?? []).map((n) => n.data.modelId),
        ].filter((id): id is string => !!id),
    ),
  ];
}
export function projectMemberModels(
  project: Parameters<typeof projectMemberIds>[0],
  models: ModelConfig[],
) {
  return projectMemberIds(project).flatMap((id) =>
    models.filter((m) => m.id === id),
  );
}
export type MemberTask = "chat" | "vision" | "generate" | "edit";
export function memberTaskIssue(model: ModelConfig, task: MemberTask): string {
  if (model.status === "demo" || !model.baseUrl.trim() || !model.modelId.trim())
    return "成员尚未配置接口地址和模型 ID";
  if (task === "generate" || task === "edit") {
    if (!modelIsImage(model)) return "需要图片生成成员";
    if (task === "edit" && !model.capabilities.includes("edit"))
      return "需要支持参考图编辑的成员";
  } else {
    if (modelIsImage(model)) return "需要文本对话成员";
    if (task === "vision" && !model.capabilities.includes("vision"))
      return "需要支持看图的对话成员";
  }
  return "";
}
