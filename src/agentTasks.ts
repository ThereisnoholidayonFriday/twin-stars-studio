import { canonicalHistory } from "./projectHistory";
import type { Project } from "./types";

export type AgentScope = {
  projectId: string;
  channel: "project" | "canvas" | "brand";
  sessionId?: string;
};
export function agentScope(
  project?: Project,
  channel: AgentScope["channel"] = "project",
): AgentScope {
  return {
    projectId: project?.id || "workspace",
    channel,
    sessionId:
      channel === "canvas"
        ? project?.activeCanvasId
        : project?.activeConversationId,
  };
}
async function call(action: string, input: unknown) {
  const response = await window.studioDesktop!.services!.call(action, input);
  if (!response.ok) throw new Error(response.error || "Agent 执行失败");
  return response.data;
}
export async function runAgentTask(
  kind: "model" | "chat" | "max" | "learning" | "project-control",
  input: unknown,
  scope: AgentScope,
  signal?: AbortSignal,
  onProgress?: (event: any) => void,
  requestId = crypto.randomUUID(),
): Promise<any> {
  signal?.throwIfAborted();
  if (
    input &&
    typeof input === "object" &&
    "project" in input &&
    input.project
  ) {
    const project = input.project as Project,
      root = canonicalHistory(project);
    input = {
      ...input,
      project: {
        ...project,
        messages: root.messages,
        conversations: root.conversations,
        canvasChat: root.canvasChat,
        canvases: root.canvases,
      },
    };
  }
  const task = await call("tasks.submit", { kind, input, scope, requestId });
  const stop = () => {
    void call("tasks.control", {
      id: task.id,
      projectId: scope.projectId,
      action: "pause",
    }).catch(() => {});
  };
  const unsubscribe = window.studioDesktop!.services!.onEvent((event) => {
    if (event.id === task.id && (event as any).progress)
      onProgress?.((event as any).progress);
  });
  signal?.addEventListener("abort", stop, { once: true });
  if (signal?.aborted) stop();
  try {
    return await call("tasks.wait", {
      id: task.id,
      projectId: scope.projectId,
    });
  } finally {
    unsubscribe?.();
    signal?.removeEventListener("abort", stop);
  }
}
