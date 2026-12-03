import { projectFolders } from "./projectResources";
import type { Project } from "./types";

/** Migrate the specific 0.1.20 intake bug, without replaying ambiguous image requests. */
export function recoverMaxWorkflow(project: Project): Project {
  const flow = project.maxWorkflow;
  if (!flow?.enabled || flow.status === "paused") return project;
  const uncertain = flow.jobs.some((job) => job.status === "reserved");
  const legacyReadingLimit =
    flow.status === "failed" &&
    flow.phase === "intake" &&
    !!projectFolders(project).length &&
    !flow.evidence &&
    flow.error === "已保存进度，发送“继续”接着处理。";
  if (flow.status !== "running" && !legacyReadingLimit) return project;
  return {
    ...project,
    maxWorkflow: {
      ...flow,
      status: uncertain ? "paused" : "waiting",
      label: uncertain ? "上次生成结果待核对" : "自动恢复已保存的流程进度",
      error: uncertain ? "请核对未完成生成请求，避免重复扣费。" : undefined,
    },
  };
}
