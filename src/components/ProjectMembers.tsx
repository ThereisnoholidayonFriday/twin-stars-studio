import { useSessionBusy } from "../projectActivity";
import { useState } from "react";
import { Plus, X, Settings2, BookOpen } from "lucide-react";
import ProjectResourcesButton from "./ProjectResources";
import ProjectMemoryDialog from "./ProjectMemoryDialog";
import type { ModelConfig, Project } from "../types";
import { projectMemberIds } from "../projectMembers";
import "./ProjectMembers.css";

export default function ProjectMembers({
  project,
  models,
  disabled,
  onChange,
  onSettings,
}: {
  project: Project;
  models: ModelConfig[];
  disabled?: boolean;
  onChange: (patch: Partial<Project>) => void;
  onSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const workbenchBusy = useSessionBusy(`workbench:${project.id}`);
  const canvasBusy = useSessionBusy(`canvas:${project.id}`);
  disabled =
    disabled ||
    workbenchBusy ||
    canvasBusy ||
    project.maxWorkflow?.status === "running";
  const ids = projectMemberIds(project);
  return (
    <div className="project-members">
      <span>项目成员</span>
      {ids.map((id) => (
        <span className="project-member" key={id}>
          {models.find((m) => m.id === id)?.name || "已移除的成员"}
          <button
            disabled={disabled}
            aria-label={`移出 ${models.find((m) => m.id === id)?.name || id}`}
            onClick={() =>
              onChange({ participantModelIds: ids.filter((i) => i !== id) })
            }
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <div className="project-members-picker">
        <button
          disabled={disabled}
          aria-label="选择项目成员"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Plus size={14} />
          添加成员
        </button>
        {open && (
          <div
            className="project-members-menu"
            role="dialog"
            aria-label="项目成员"
          >
            <header>
              <strong>项目成员</strong>
              <button aria-label="关闭成员选择" onClick={() => setOpen(false)}>
                <X size={15} />
              </button>
            </header>
            <p>按任务自动分配。可加入对话、看图和图片生成成员。</p>
            {models.map((model) => (
              <label key={model.id}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={ids.includes(model.id)}
                  onChange={(e) =>
                    onChange({
                      participantModelIds: e.target.checked
                        ? [...ids, model.id]
                        : ids.filter((id) => id !== model.id),
                    })
                  }
                />
                <span>
                  <strong>{model.name}</strong>
                  <small>
                    {model.capabilities
                      .map(
                        (c) =>
                          ({
                            text: "对话",
                            vision: "看图",
                            image: "生图",
                            edit: "改图",
                          })[c as "text"] || c,
                      )
                      .join(" · ")}
                  </small>
                </span>
              </label>
            ))}
            <button onClick={onSettings}>
              <Settings2 size={14} />
              管理 API 与成员
            </button>
          </div>
        )}
      </div>
      <ProjectResourcesButton project={project} onChange={onChange} />
      <button
        className="project-memory-button"
        disabled={disabled}
        onClick={() => setMemoryOpen(true)}
      >
        <BookOpen size={14} />
        项目记忆
      </button>
      {memoryOpen && (
        <ProjectMemoryDialog
          project={project}
          onChange={onChange}
          onClose={() => setMemoryOpen(false)}
        />
      )}
    </div>
  );
}
