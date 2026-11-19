import { focusProjectRun } from '../deliveryPresentation';
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ModelConfig, Project } from "../types";
import { coordinatorAssignments } from "../projectCoordinator";
import { studioCall } from "../studioServices";
import ProjectMemoryDialog from "./ProjectMemoryDialog";
import SkillRunPanel from "./SkillRunPanel";
import RuntimeDiagnostics from "./RuntimeDiagnostics";
import AgentLearningPanel from "./AgentLearningPanel";
import MemoryJournal from "./MemoryJournal";
import AgentTaskTimeline from "./AgentTaskTimeline";
import "./ProjectCoordinator.css";
import "./ProjectConversation.css";

export function ProjectSettings({
  project,
  models,
  onChange,
}: {
  project: Project;
  models: ModelConfig[];
  onChange: (patch: Partial<Project>) => void;
}) {
  const [recordsOpen, setRecordsOpen] = useState(false);
  return (
    <section className="project-settings-content">
      <h2>{project.name}</h2>
      <p>任务默认使用已设置的模型，按能力分工；已有运行保留启动时的配置。</p>
      {(
        <>
          <details><summary>模型分工（可选覆盖）</summary>
          <div className="coordinator-assignments">
            {coordinatorAssignments(project, models).map((role) => (
              <label key={role.key}>
                {role.label}
                <select
                  value={project.coordinator?.[role.key] || ""}
                  onChange={(e) =>
                    onChange({
                      coordinator: {
                        ...project.coordinator,
                        [role.key]: e.target.value || undefined,
                      },
                    })
                  }
                >
                  <option value="">使用默认模型{role.selected ? ` · ${role.selected.name}` : ''}</option>
                  {role.candidates.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                {role.issue && <small>{role.issue}</small>}
              </label>
            ))}
          </div>
          </details>
          <details>
            <summary>记忆与来源管理</summary>
            <ProjectMemoryDialog
              embedded
              project={project}
              onChange={onChange}
              onClose={() => {}}
            />
          </details>
          <details>
            <summary>学习规则、撤回与备份</summary>
            <AgentLearningPanel project={project} models={models} />
          </details>
          <details>
            <summary>运行诊断</summary>
            <RuntimeDiagnostics project={project} models={models} />
          </details>
          <details onToggle={event => setRecordsOpen(event.currentTarget.open)}>
            <summary>执行记录与来源</summary>
            {recordsOpen && <>
              {project.skillRunId && <SkillRunPanel project={project} models={models} onChange={onChange}/>}
              <AgentTaskTimeline project={project}/>
              <MemoryJournal project={project}/>
            </>}
          </details>
          {(project.requirements.length > 0 || project.tasks.length > 0 || project.researchDocuments?.length || project.designSets?.length) && <details>
            <summary>已有阶段资料与历史结果</summary>
            <p>保留原有资料、结果与状态。此处仅查看，不启动或跳过流程。</p>
            {project.requirements.map(item => <div key={item.id}><h3>{item.title} · {item.size}</h3><p>{item.description}</p><p>{item.copy}</p></div>)}
            {project.researchDocuments?.map(item => <details key={item.id}><summary>{item.name}</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{item.content || '原文件可从项目素材查看'}</pre></details>)}
            {!!project.designSets?.length && <details><summary>已保存的方向与版本</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(project.designSets, null, 2)}</pre></details>}
            {!!project.tasks.length && <details><summary>原制作任务记录</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(project.tasks, null, 2)}</pre></details>}
          </details>}
        </>
      )}
    </section>
  );
}

export default function ProjectCoordinator({
  project,
  models,
  workspace,
  onChange,
}: {
  project: Project;
  models: ModelConfig[];
  workspace?: ReactNode;
  onChange: (patch: Partial<Project>) => void;
}) {
  const [error, setError] = useState("");
  const latest = useRef(project);
  latest.current = project;
  useEffect(() => {
    if (!window.studioDesktop?.services || project.skillRunId || project.workflowDemo) return;
    let alive = true;
    void studioCall("coordinator.current", { projectId: project.id })
      .then((run) => {
        if (alive && run && !latest.current.skillRunId)
          onChange({ skillRunId: run.id });
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [project.id, project.skillRunId]);
  useEffect(() => {
    if (!window.studioDesktop?.services || project.workflowDemo) return;
    let alive = true;
    const timer = setTimeout(() => {
      void studioCall("learning.observe", { project: latest.current })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [
    project.id,
    JSON.stringify(project.messages.map((m) => [m.id, m.text, m.deletedAt])),
    project.memory?.enabled,
  ]);
  useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      focusProjectRun(project.id, detail);
    };
    window.addEventListener("studio:coordinator-open", show);
    return () => window.removeEventListener("studio:coordinator-open", show);
  }, [project.id]);
  return (
    <div
      className="project-conversation-results"
      id={`project-flow-${project.id}`}
      tabIndex={-1}
    >
      {error && <p role="alert">{error}</p>}
      {project.skillRunId ? (
        <SkillRunPanel
          project={project}
          models={models}
          onChange={onChange}
          conversation
        />
      ) : null}
    </div>
  );
}
