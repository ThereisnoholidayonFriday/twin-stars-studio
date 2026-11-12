import { agentScope, runAgentTask } from "./agentTasks";
import type { ModelConfig, Project } from "./types";
import {
  extractMaxProject,
  prepareSkillProject,
  studioCall,
} from "./studioServices";
export function projectCommand(text: string) {
  const value = text.replace(/^@项目(?:总管)?\s*/, "").trim();
  if (
    /^(?:请)?(?:暂停|停止)(?:项目|任务|执行|生成|制作|一下|新增调用)*[。！!]?$/u.test(
      value,
    )
  )
    return "pause";
  if (
    /^(?:请)?(?:恢复|继续)(?:项目|任务|执行|生成|制作)*[。！!]?$/u.test(value)
  )
    return "resume";
  if (
    /^(?:查看|查询|现在|当前)?(?:进度|状态|做到哪了|完成了吗)[？?。]?$/u.test(
      value,
    )
  )
    return "status";
  if (/[？?]$|^(?:请)?(?:解释|讨论|为什么|如何|怎么)/u.test(value)) return null;
  if (/^(?:请)?(?:重新读取|更新资料|重新解析)/u.test(value)) return "refresh";
  if (/^(?:请|帮我)?(?:修改|修订|调整|把|改成|改为|不要)/u.test(value))
    return "revise";
  return null;
}
export async function executeProjectCommand(
  project: Project,
  models: ModelConfig[],
  text: string,
  onChange: (patch: Partial<Project>) => void,
) {
  const command = projectCommand(text);
  if (!project.skillRunId || !command) return null;
  const run = await studioCall("runs.get", { id: project.skillRunId });
  if (command === "status") return run.label || "正在读取当前任务状态";
  if (command === "pause" || command === "resume") {
    if (command === "resume" && run.waiting && run.status === "waiting")
      return "当前需要完成对话中的确认卡，确认后项目会自动继续。";
    const next = await studioCall(
      command === "pause" ? "runs.pause" : "runs.resume",
      { id: run.id },
    );
    return (
      next.label ||
      (command === "pause"
        ? "项目已暂停新增调用，已有结果保留。"
        : "项目已恢复。")
    );
  }
  if (command === "refresh") {
    const current = await extractMaxProject(project, "", onChange);
    await runAgentTask(
      "project-control",
      {
        runId: run.id,
        action: "refresh",
        project: await prepareSkillProject(current),
        models,
      },
      agentScope(project),
    );
    return "已更新资料与配置，项目将检查受影响的阶段并继续。";
  }
  const generated = run.assets || [];
  const assetIds = [
    ...new Set<string>(
      generated
        .filter((a: any) => text.includes(a.assetId))
        .map((a: any) => a.assetId),
    ),
  ];
  if (generated.length && !assetIds.length && !/全部|整套|所有图片/.test(text))
    return "请在修订要求中写明图片编号，或明确“整套”；已有图片和生成次数会保留。";
  if (generated.length && !assetIds.length)
    assetIds.push(...new Set<string>(generated.map((a: any) => a.assetId)));
  await runAgentTask(
    "project-control",
    {
      runId: run.id,
      action: generated.length ? "revise" : "revise-stage",
      value: {
        request: text,
        assetIds,
        stage: "requirements",
        waitingVersion: run.waiting?.version,
      },
    },
    agentScope(project),
  );
  return "已记录修订，保留无关结果与原预算；受影响的方案或图片将重新检查。";
}
