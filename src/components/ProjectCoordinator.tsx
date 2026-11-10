import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Network, ArrowLeft, FolderOpen, ShieldCheck } from 'lucide-react';
import type { ModelConfig, Project } from '../types';
import { coordinatorAssignments, coordinatorStatus } from '../projectCoordinator';
import { projectFolders } from '../projectResources';
import { useProjectSessionVisibility } from '../projectActivity';
import { startMaxProject, studioCall } from '../studioServices';
import ProjectResourcesButton from './ProjectResources';
import ProjectMemoryDialog from './ProjectMemoryDialog';
import SkillRunPanel from './SkillRunPanel';
import RuntimeDiagnostics from './RuntimeDiagnostics';
import AgentLearningPanel from './AgentLearningPanel';
import './ProjectCoordinator.css';

type Props = { project: Project; models: ModelConfig[]; disabled?: boolean; workspace?: ReactNode; onChange: (patch: Partial<Project>) => void; onBusyChange: (busy: boolean) => void };
export default function ProjectCoordinator({ project, models, disabled, workspace, onChange, onBusyChange }: Props) {
  const [open, setOpen] = useState(false), [goal, setGoal] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [run, setRun] = useState<any>();
  const [section, setSection] = useState('flow');
  const [memoryOpened, setMemoryOpened] = useState(false);
  useEffect(() => { if (section === 'memory') setMemoryOpened(true); }, [section]);
  const visible = useProjectSessionVisibility();
  const starting = useRef(false), previousRun = useRef(project.skillRunId);
  const latest = useRef(project); latest.current = project;
  const [progress, setProgress] = useState('');
  const assignments = coordinatorAssignments(project, models);
  const running = busy || ['running', 'queued'].includes(run?.status);
  const locked = disabled || running || !!run?.inFlight;
  useEffect(() => {
    if (project.skillRunId || !window.studioDesktop?.services) return;
    let alive = true;
    void studioCall('coordinator.current', { projectId: project.id }).then(current => {
      if (alive && current) { setRun(current); onChange({ skillRunId: current.id, autoRunPaused: true }); }
    }).catch(cause => { if (alive) setError((cause as Error).message); });
    return () => { alive = false; };
  }, [project.id, project.skillRunId]);
  useEffect(() => { onBusyChange(running); return () => onBusyChange(false); }, [running, onBusyChange]);
  useEffect(() => {
    if (project.skillRunId && previousRun.current !== project.skillRunId) setSection('flow');
    previousRun.current = project.skillRunId;
  }, [project.skillRunId]);
  useEffect(() => {
    const show = (event: Event) => { const detail = (event as CustomEvent).detail; if ((typeof detail === 'string' ? detail : detail?.projectId) === project.id) { setSection(detail?.section === 'memory' ? 'memory' : 'flow'); setOpen(true); } };
    const hide = (event: Event) => { if ((event as CustomEvent).detail === project.id) setOpen(false); };
    window.addEventListener('studio:coordinator-open', show);
    window.addEventListener('studio:coordinator-close', hide);
    return () => { window.removeEventListener('studio:coordinator-open', show); window.removeEventListener('studio:coordinator-close', hide); };
  }, [project.id]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open]);
  async function start() {
    if (starting.current || !goal.trim() || project.skillRunId) return;
    starting.current = true; setBusy(true); setError('');
    try {
      const result = await startMaxProject(project, models, goal.trim(), onChange, setProgress, () => latest.current);
      onChange({ skillRunId: result.id, autoRunPaused: true, messages: [...latest.current.messages, { id: crypto.randomUUID(), role: 'user', text: goal.trim(), time: new Date().toISOString() }] });
      setRun(result); setGoal('');
    } catch (cause) { setError((cause as Error).message); }
    finally { starting.current = false; setBusy(false); }
  }
  return <>
    <button className="project-coordinator-chip" aria-label="项目总管" aria-expanded={open} onClick={() => setOpen(true)}>
      <Network size={14} /><strong>项目总管</strong><span data-status={run?.status || 'idle'}>{coordinatorStatus[run?.status] || '待命'}</span>
    </button>
    {(open || project.skillRunId) && createPortal(<div className="coordinator-overlay" hidden={!open || !visible} onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="coordinator-dialog coordinator-dialog-workspace coordinator-fused" role="dialog" aria-modal="true" aria-label="项目总管控制台">
        <header><div><small>{project.name}</small><h2><Network size={22} />项目总管</h2></div><button className="button secondary" aria-label="返回当前项目" onClick={() => setOpen(false)}><ArrowLeft size={16} />返回当前项目</button></header>
        <nav className="coordinator-tabs" aria-label="总管功能"><button className={section === 'flow' ? 'active' : ''} onClick={() => setSection('flow')}>项目流程</button><button className={section === 'memory' ? 'active' : ''} onClick={() => setSection('memory')}>项目记忆</button><button className={section === 'learning' ? 'active' : ''} onClick={() => setSection('learning')}>规则与学习</button></nav>
        <div hidden={section !== 'flow'}>
        <p className="coordinator-intro">查看各阶段资料、结果与制作清单。已确认的步骤连续执行；切换阶段只改变查看内容。</p>
        <details className="coordinator-model-settings" open={!project.skillRunId}><summary>项目资料、目录与运行设置</summary>
        <div className="coordinator-assignments">{assignments.map(role => <label key={role.key}><strong>{role.label}</strong><select aria-label={role.label} disabled={locked} value={project.coordinator?.[role.key] || ''} onChange={event => onChange({ coordinator: { ...project.coordinator, [role.key]: event.target.value || undefined } })}>
          <option value="">{role.candidates.length ? `自动 · ${role.candidates[0].name}` : '需要相应能力的项目成员'}</option>
          {project.coordinator?.[role.key] && !role.candidates.some(m => m.id === project.coordinator?.[role.key]) && <option value={project.coordinator[role.key]}>已指定成员不可用</option>}
          {role.candidates.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
        </select><small className={role.issue ? 'coordinator-error' : ''}>{role.issue || role.description}</small></label>)}</div>
        <p className="coordinator-note">只调度已加入本项目的成员。同一模型可承担多个角色，终检使用独立上下文。{project.skillRunId && '当前任务使用下面记录的分工；调整后需暂停并重新读取资料，将新配置应用到任务。'}</p>
        <div className="coordinator-resources"><FolderOpen size={18} /><div><strong>资料来源与项目副本</strong><small>{projectFolders(project).length} 个关联文件夹 · {project.documents.length} 份文档 · {project.assets.filter(a => !a.deletedAt && !a.archivedAt && a.origin === 'import').length} 张导入图片</small></div><ProjectResourcesButton project={project} onChange={onChange} openMaterials /></div>
        <details className="coordinator-directory-scope"><summary>指定目录与访问范围</summary>{projectFolders(project).map(folder => <p key={folder.id}><b>{folder.name} · 只读资料</b><br/><code>{folder.path}</code><br/><small>供当前项目读取、检索与提取来源；解除关联不删除原文件。</small></p>)}{!projectFolders(project).length && <p>通过“项目素材”选择需要关联的本机文件夹。</p>}<p>流程缓存写入软件本机目录。另存图片或交付包时由你选择输出目录；本流程不会修改输入目录中的原文件。系统文件占用或磁盘写入失败会单独诊断。</p></details>
        <p className="coordinator-note"><ShieldCheck size={14} /> 保留产品身份、准确文案、尺寸与来源。失败项在原预算内修正；待确认、缺资料或额度用尽会明确停留在待办，未经检查的图片保持待审。</p>
        <RuntimeDiagnostics key={project.id} project={project} models={models} />
        </details>
        {error && <p role="alert" className="coordinator-error">{error}</p>}
        {busy && <p role="status">{progress || '正在接手项目…'}</p>}
        {!project.skillRunId && <div className="coordinator-start"><label htmlFor={`coordinator-goal-${project.id}`}>把任务交给总管</label><textarea id={`coordinator-goal-${project.id}`} value={goal} onChange={event => setGoal(event.target.value)} placeholder="例如：根据项目资料制作这套详情页，保留产品结构，逐图落实图需和文案。" disabled={busy} /><button className="button primary" disabled={disabled || busy || !goal.trim() || assignments.some(role => role.issue)} onClick={() => void start()}>{busy ? '正在接手项目…' : '交给总管并读取资料'}</button><small>读取后确认等级、生成路径和样图模式，再确认大纲与实际样图方向。</small></div>}
        {project.skillRunId ? <SkillRunPanel key={project.skillRunId} project={project} models={models} onChange={onChange} onRunChange={setRun} workspace={workspace} /> : workspace && <div className="coordinator-workspace">{workspace}</div>}
        </div>
        <div hidden={section !== 'memory'}>{(section === 'memory' || memoryOpened) && <ProjectMemoryDialog embedded project={project} onChange={onChange} onClose={() => { setSection('flow'); setMemoryOpened(false); }} />}</div>
        {section === 'learning' && <AgentLearningPanel key={project.id} project={project} models={models} />}
      </section>
    </div>, document.body)}
  </>;
}
