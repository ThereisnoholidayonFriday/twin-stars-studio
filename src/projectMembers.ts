import type { ModelConfig, Project } from "./types";
import { supportsModelTask, type ModelTask } from "./modelCapabilities";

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
export type MemberTask = ModelTask;
export function memberTaskIssue(model: ModelConfig, task: MemberTask): string {
  if (model.status === "demo" || !model.baseUrl.trim() || !model.modelId.trim())
    return "成员尚未配置接口地址和模型 ID";
  if (!supportsModelTask(model, task)) return {
    chat: "需要支持文本对话的成员",
    vision: "需要支持看图的成员",
    generate: "需要支持图片生成的成员",
    edit: "需要支持参考图编辑的成员",
    mask: "需要支持蒙版编辑的成员",
  }[task];
  return "";
}
