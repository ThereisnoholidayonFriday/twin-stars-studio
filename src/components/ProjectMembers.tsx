import { isChildConversation } from '../projectConversations';
import ProjectConversations from './ProjectConversations';
import ProjectResourcesButton from './ProjectResources';
import ProjectMemoryDialog from './ProjectMemoryDialog';
import { projectConversation, projectMemory } from '../projectMemory';
import { useConfirm } from './LifecycleControls';
import { useSessionBusy } from "../projectActivity";
import { useState, useRef, useEffect, useLayoutEffect, useId, type ReactNode } from "react";
import { Plus, X, Settings2 } from "lucide-react";
import ProjectCoordinator from './ProjectCoordinator';
import type { ModelConfig, Project } from "../types";
import { projectMemberIds } from "../projectMembers";
import { modelCapabilities, type ModelCapability } from '../modelCapabilities';
import { capabilityLabels, CapabilityStatus } from './ModelCapabilityChecks';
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => { const node = menuRef.current; const close = () => setOpen(false); node?.addEventListener('dismiss-menu', close); return () => node?.removeEventListener('dismiss-menu', close); }, []);
  const [open, setOpen] = useState(false);
  const [capability, setCapability] = useState<ModelCapability | 'all'>('all');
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
  useLayoutEffect(() => {
    const panel = panelRef.current, trigger = triggerRef.current;
    if (!open || !panel || !trigger) return;
    // The top layer escapes the workspace's overflow clipping without a portal:
    // the existing transient-menu dismissal still contains both trigger and panel.
    panel.showPopover?.();
    const place = () => {
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft || 0, viewportTop = viewport?.offsetTop || 0;
      const viewportWidth = viewport?.width || document.documentElement.clientWidth;
      const viewportHeight = viewport?.height || window.innerHeight;
      const margin = 8, gap = 6;
      const width = Math.min(290, Math.max(0, viewportWidth - margin * 2));
      panel.style.width = `${width}px`;
      const rect = trigger.getBoundingClientRect();
      const below = Math.max(0, viewportTop + viewportHeight - rect.bottom - gap - margin);
      const above = Math.max(0, rect.top - viewportTop - gap - margin);
      const desiredHeight = Math.min(390, panel.scrollHeight + 2);
      const upward = below < desiredHeight && above > below;
      const maxHeight = Math.min(390, upward ? above : below, viewportHeight - margin * 2);
      panel.style.maxHeight = `${Math.max(0, maxHeight)}px`;
      const height = panel.getBoundingClientRect().height;
      const left = Math.max(viewportLeft + margin, Math.min(rect.right - width, viewportLeft + viewportWidth - width - margin));
      const preferredTop = upward ? rect.top - gap - height : rect.bottom + gap;
      const top = Math.max(viewportTop + margin, Math.min(preferredTop, viewportTop + viewportHeight - height - margin));
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.visibility = 'visible';
    };
    const scrolled = (event: Event) => { if (!panel.contains(event.target as Node)) place(); };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(trigger);
    observer.observe(menuRef.current!.parentElement!);
    observer.observe(panel);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scrolled, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scrolled, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [open, ids.join('|'), models.length, capability]);
  return (
    <div className="project-members">
      <span>项目成员</span>
      <ProjectConversations project={project}/>
      <button className="project-memory-button" title="自动保存整个项目的对话，查看和搜索全部原文" onClick={()=>setMemoryOpen(true)}>项目记忆 · {projectMemory(project).enabled ? `${projectConversation(project,true).length} 条` : '已暂停引用'}</button>
      {memoryOpen && <ProjectMemoryDialog project={project} onChange={onChange} onClose={()=>setMemoryOpen(false)}/>}
      {isChildConversation(project) ? null : project.kind === 'chat' ? <button className="project-coordinator-chip" onClick={async () => { if (await confirm({ title: '升级为方案决策？', description: '保留对话、资料和画布，启用 Twin Stars 完整流程。', confirmLabel: '升级为方案决策' })) onChange({ kind: 'decision', category: 'set', skillBinding: { id: 'twin-stars-agent-max', version: '6.0-commercial-v1-studio.2' } }); }}>升级为方案决策</button> : project.kind === 'canvas' ? null : <ProjectCoordinator project={project} models={models} onChange={onChange} disabled={otherBusy} onBusyChange={setCoordinatorBusy} workspace={coordinatorWorkspace} />}
      {project.kind !== 'decision' && <ProjectResourcesButton project={project} onChange={onChange} openMaterials={!!project.activeConversationId}/>}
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
          ref={triggerRef}
          disabled={disabled}
          aria-label="选择项目成员"
          aria-haspopup="dialog"
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Plus size={14} />
          添加成员
        </button>
        {open && (
          <div
            ref={panelRef}
            id={panelId}
            popover="manual"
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
            <select className="project-members-filter" aria-label="筛选成员能力" value={capability} onChange={event => setCapability(event.target.value as ModelCapability | 'all')}><option value="all">全部能力</option>{capabilityLabels.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
            {models.filter(model => capability === 'all' || modelCapabilities(model).includes(capability)).map((model) => (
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
                    {modelCapabilities(model).map(c => capabilityLabels.find(item => item.id === c)?.label).join(' · ')}
                    {capability !== 'all' && <> · <CapabilityStatus model={model} capability={capability} /></>}
                  </small>
                </span>
              </label>
            ))}
            {!models.some(model => capability === 'all' || modelCapabilities(model).includes(capability)) && <p>没有声明这项能力的模型，可在模型设置中添加或调整。</p>}
            <button onClick={() => { setOpen(false); onSettings(); }}>
              <Settings2 size={14} />
              管理 API 与成员
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
