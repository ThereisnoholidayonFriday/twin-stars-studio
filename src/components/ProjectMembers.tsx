import { isChildConversation } from '../projectConversations';
import ProjectConversations from './ProjectConversations';
import ProjectResourcesButton from './ProjectResources';
import ProjectMemoryDialog from './ProjectMemoryDialog';
import { projectConversation, projectMemory } from '../projectMemory';
import { useConfirm } from './LifecycleControls';
import { useSessionBusy } from "../projectActivity";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { Plus, X, Settings2 } from "lucide-react";
import ProjectCoordinator from './ProjectCoordinator';
import type { ModelConfig, Project } from "../types";
import { projectMemberIds } from "../projectMembers";
import "./ProjectMembers.css";

export default function ProjectMembers({
  project,
  models,
  disabled,
  onChange,
  onSettings,
  coordinatorWorkspace,
}: {
  project: Project;
  models: ModelConfig[];
  disabled?: boolean;
  onChange: (patch: Partial<Project>) => void;
  onSettings: () => void;
  coordinatorWorkspace?: ReactNode;
}) {
  const confirm = useConfirm();
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const node = menuRef.current; const close = () => setOpen(false); node?.addEventListener('dismiss-menu', close); return () => node?.removeEventListener('dismiss-menu', close); }, []);
  const [open, setOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [coordinatorBusy, setCoordinatorBusy] = useState(false);
  const workbenchBusy = useSessionBusy(isChildConversation(project) ? `workbench:${project.id}:${project.activeConversationId}` : `workbench:${project.id}`);
  const canvasBusy = useSessionBusy(`canvas:${project.id}:${project.activeCanvasId}`);
  disabled =
    disabled ||
    workbenchBusy ||
    canvasBusy ||
    project.maxWorkflow?.status === "running";
  const ids = projectMemberIds(project);
  const otherBusy = disabled;
  disabled = disabled || coordinatorBusy;
  return (
    <div className="project-members">
      <span>项目成员</span>
      <ProjectConversations project={project}/>
      <button className="project-memory-button" title="自动保存整个项目的对话，查看和搜索全部原文" onClick={()=>setMemoryOpen(true)}>项目记忆 · {projectMemory(project).enabled ? `${projectConversation(project,true).length} 条` : '已暂停引用'}</button>
      {memoryOpen && <ProjectMemoryDialog project={project} onChange={onChange} onClose={()=>setMemoryOpen(false)}/>}
      {isChildConversation(project) ? null : project.kind === 'chat' ? <button className="project-coordinator-chip" onClick={async () => { if (await confirm({ title: '升级为方案决策？', description: '保留对话、资料和画布，启用 Twin Stars 完整流程。', confirmLabel: '升级为方案决策' })) onChange({ kind: 'decision', category: 'set', skillBinding: { id: 'twin-stars-agent-max', version: '6.0-commercial-v1-studio.2' } }); }}>升级为方案决策</button> : project.kind === 'canvas' ? null : <ProjectCoordinator project={project} models={models} onChange={onChange} disabled={otherBusy} onBusyChange={setCoordinatorBusy} workspace={coordinatorWorkspace} />}
      {project.kind !== 'decision' && <ProjectResourcesButton project={project} onChange={onChange}/>}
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
      <div className="project-members-picker" data-transient-menu ref={menuRef}>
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
    </div>
  );
}
