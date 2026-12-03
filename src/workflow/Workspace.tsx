import { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  FolderOpen,
  BookOpen,
  Palette,
  Settings as SettingsIcon,
  Upload,
  PanelRightClose,
  PanelRightOpen,
  Check,
  Pause,
  Download,
  RefreshCw,
  ArrowRight,
  Image as ImageIcon,
  Search,
  LayoutGrid,
  Images,
  ChevronDown,
  Star,
} from "lucide-react";
import { api, download, states } from "./api";
import { TaskTiming } from "./interaction";
import { ChatWorkspace } from "./ChatWorkspace";
import './chat-workspace.css';
import "./interaction.css";
import type {
  Action,
  Project,
  Workspace,
  FileResult,
  ProjectFile,
  Job,
  LibraryType,
  PersonalProfile,
} from "./types";
import { ConversationHistory } from "./ConversationHistory";
import "./compact-workflow.css";
import { ProjectSidebar } from "./ProjectSidebar";
import { ProjectTree } from "./ProjectTree";
import { Libraries, Updates } from "./panels";
import { ProjectMaterials } from "./libraries";
import { SettingsCenter, type SettingsPage } from "./settings";
import { WorkbenchHome, NewProjectDialog } from "./WorkbenchHome";
import InspirationCanvas, { flushCurrentCanvas } from "./InspirationCanvas";
export type Dispatch = (
  action: Action,
  input?: Record<string, unknown>,
  accepted?: () => void,
) => Promise<unknown>;
export default function Studio() {
  useEffect(() => {
    const host = window as Window & { __twinPrepareClose?: () => Promise<void> };
    host.__twinPrepareClose = flushCurrentCanvas;
    return () => { delete host.__twinPrepareClose; };
  }, []);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [project, setProject] = useState<Project>();
  const [current, applyCurrent] = useState("");
  const setCurrent = (id: string) => { void flushCurrentCanvas().then(() => { currentRef.current = id; applyCurrent(id); }).catch(e => setError(e.message)); };
  const currentRef = useRef(current);
  const refreshSequence = useRef(0);
  const projectCache = useRef(new Map<string, Project>());
  const selectedSessions = useRef(new Map<string, string>());
  currentRef.current = current;
  const [section, applySection] = useState("project");
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const setSection = (value: string) => { void flushCurrentCanvas().then(() => { sectionRef.current = value; applySection(value); }).catch(e => setError(e.message)); };
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("models");
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  const [materialsProjectId, setMaterialsProjectId] = useState("");
  const [profile, setProfile] = useState<PersonalProfile>({
    name: "设计师",
    bio: "",
    avatar: "",
  });
  const [right, setRight] = useState(true);
  const [tab, setTab] = useState("资料");
  const [file, setFile] = useState<FileResult>();
  const [jobId, setJobId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = `${current}:${project?.id === current ? project.activeSessionId : selectedSessions.current.get(current) || ""}`;
  const text = drafts[draftKey] || "";
  const setText = (value: string | ((old: string) => string)) =>
    setDrafts((previous) => ({
      ...previous,
      [draftKey]:
        typeof value === "function" ? value(previous[draftKey] || "") : value,
    }));
  const draftRevision = useRef(new Map<string, number>());
  const [revisionTarget, setRevisionTarget] = useState<Job>();
  const composerContext = useRef("");
  composerContext.current = `${current}:${project?.activeSessionId || ""}`;
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    void api
      .call<PersonalProfile>("profile.get")
      .then(setProfile)
      .catch((e) => setError(e.message));
  }, []);
  const openProject = async (id: string) => {
    try {
      await flushCurrentCanvas();
      setNotice("");
      setError("");
      currentRef.current = id;
      applyCurrent(id);
      setProject(projectCache.current.get(id));
      sectionRef.current = "project";
      applySection("project");
      setTab("资料");
    } catch (e) { setError((e as Error).message); }
  };
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const id = currentRef.current;
    const [w, p] = await Promise.all([
      api.call<Workspace>("workspace.list"),
      id
        ? api.call<Project>("project.get", {
            projectId: id,
            sessionId: selectedSessions.current.get(id),
          })
        : undefined,
    ]);
    if (sequence !== refreshSequence.current) return;
    setWorkspace(w);
    if (p) projectCache.current.set(id, p);
    if (currentRef.current === id && p) setProject(p);
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
    let timer: ReturnType<typeof setTimeout>;
    const unsub = api.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(
        () => void refresh().catch((e) => setError(e.message)),
        150,
      );
    });
    return () => {
      unsub();
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    setFile(undefined);
    setSlotId("");
    setJobId("");
    setRevisionTarget(undefined);
    setProject(previous => previous?.id === current ? previous : undefined);
    if (current) void refresh().catch((e) => setError(e.message));
    else setProject(undefined);
  }, [current, refresh]);
  const act: Dispatch = async (action, input = {}, accepted) => {
    const requestedProject = currentRef.current;
    const requestedSection = sectionRef.current;
    setPending(true);
    setError("");
    try {
      await flushCurrentCanvas();
      const result = await api.call<Record<string, unknown>>(action, {
        projectId: current,
        ...input,
      });
      accepted?.();
      if (result?.data && result?.name)
        download(String(result.data), String(result.name));
      if (result?.path) setNotice("已保存到 " + result.path);
      if (action === "session.create" && result.id && result.activeSessionId)
        selectedSessions.current.set(String(result.id), String(result.activeSessionId));
      if (
        ["project.create", "project.reuse", "workspace.import"].includes(action)
      ) {
        if (currentRef.current === requestedProject) {
          currentRef.current = String(result.id);
          applyCurrent(String(result.id));
          setProject(undefined);
          if (sectionRef.current === requestedSection) {
            sectionRef.current = "project";
            applySection("project");
          }
        }
      }
      await refresh();
      if (
        ["project.status", "project.archive"].includes(action) &&
        result?.id === currentRef.current &&
        (result.archived || result.deleted)
      ) {
        setCurrent("");
        setSection("project");
      }
      return result;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setPending(false);
    }
  };
  const run = (action: Action, input?: Record<string, unknown>) =>
    void act(action, input).catch(() => {});
  const openFile = async (f: ProjectFile) => {
    try {
      const result = await api.call<FileResult>("file.read", {
        projectId: current,
        fileId: f.id,
      });
      setFile(result);
      setTab("文件");
      setRight(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const openJob = (j: Job) => {
    setJobId(j.id);
    setSlotId(j.slotId);
    setTab("图片");
    setRight(true);
  };
  const submit = async (options: Record<string, unknown> = {}) => {
    if (
      !text.trim() ||
      pending ||
      project?.busy ||
      submitting.current ||
      !project?.sessions.some(
        (s) => s.id === project.activeSessionId && !s.archived && !s.deleted,
      )
    )
      return false;
    submitting.current = true;
    const submitted = text;
    const revision = draftRevision.current.get(draftKey) || 0;
    const context = composerContext.current;
    let accepted = false;
    setText("");
    try {
      await act(
        "task.message",
        {
          text,
          ...options,
          sessionId: project?.activeSessionId,
          slotId: revisionTarget?.slotId,
          baseJobId: revisionTarget?.id,
          fileId:
            tab === "文件" && file && !file.readonly ? file.file.id : undefined,
          expectedVersion: file?.file.versions.at(-1)?.id,
        },
        () => {
          accepted = true;
        },
      );
      if (composerContext.current === context) setRevisionTarget(undefined);
    } catch {
      // Rejected sends retain the draft. A refresh failure after acceptance
      // must not restore an already-sent message or erase a newer draft.
      if (!accepted && (draftRevision.current.get(draftKey) || 0) === revision)
        setText((draft) => draft || submitted);
    } finally {
      submitting.current = false;
    }
    return accepted;
  };
  const busy = pending || !!project?.busy;
  const currentSession = project?.sessions.find(
    (s) => s.id === project.activeSessionId && !s.archived && !s.deleted,
  );
  const planReady =
    !!project?.plan &&
    !project.planIssues.length &&
    !project.run.gaps.length &&
    project.run.mode !== "documents";
  const currentSample =
    project?.plan &&
    [...project.run.jobs]
      .reverse()
      .find(
        (j) =>
          j.slotId === project.plan?.sampleSlotId &&
          j.signature === project.signatures[j.slotId] &&
          j.status === "completed",
      );
  const hasPlan = project?.run.approvals.some(
    (a) => a.kind === "plan" && a.signature === project.planSignature,
  );
  const hasSample = project?.run.approvals.some(
    (a) => a.kind === "sample" && a.planSignature === project.planSignature,
  );
  const hasCurrentResults = project?.run.jobs.some(
    (j) =>
      j.status === "completed" && j.signature === project.signatures[j.slotId],
  );
  return (
    <div
      className={
        "studio-shell ios-studio " +
        (section === "settings" ? "is-settings" : "")
      }
    >
      <aside className="sidebar" aria-label="项目与工作空间">
        <button
          className="wordmark"
          title="Twin Stars Studio 首页"
          onClick={() => {
            setCurrent("");
            setSection("project");
          }}
        >
          <img
            src="/images/twin-stars-icon.png"
            alt="Twin Stars"
            width="40"
            height="40"
          />
          <span>
            Twin Stars<small>STUDIO</small>
          </span>
        </button>
        <button
          className="new-project"
          onClick={() => {
            setCurrent("");
            setSection("project");
            setCreating(true);
          }}
        >
          <Plus size={17} />
          新建项目
        </button>
        <nav aria-label="工作空间导航">
          <button
            className={"nav-item " + (section === "project" ? "active" : "")}
            onClick={() => {
              setCurrent("");
              setSection("project");
            }}
          >
            <LayoutGrid size={18} />
            工作空间
          </button>
          <button
            className={
              "nav-item " +
              (["assets", "prompts", "materials"].includes(section)
                ? "active"
                : "")
            }
            aria-expanded={libraryExpanded}
            aria-controls="library-subnav"
            onClick={() => {
              setLibraryExpanded(
                !libraryExpanded ||
                  !["assets", "prompts", "materials"].includes(section),
              );
              if (!["assets", "prompts", "materials"].includes(section))
                setSection("materials");
            }}
          >
            <Images size={18} />
            <span>素材库</span>
            <ChevronDown size={14} />
          </button>
          {libraryExpanded && (
            <div className="library-subnav" id="library-subnav">
              <button
                className={
                  "nav-item " + (section === "materials" ? "active" : "")
                }
                onClick={() => {
                  setMaterialsProjectId("");
                  setSection("materials");
                }}
              >
                <FolderOpen size={15} />
                项目素材
              </button>
              <button
                className={"nav-item " + (section === "assets" ? "active" : "")}
                onClick={() => setSection("assets")}
              >
                <Star size={15} />
                公共资产库
              </button>
              <button
                className={
                  "nav-item " + (section === "prompts" ? "active" : "")
                }
                onClick={() => setSection("prompts")}
              >
                <BookOpen size={15} />
                提示词库
              </button>
            </div>
          )}
          <button
            className={"nav-item " + (section === "brands" ? "active" : "")}
            onClick={() => setSection("brands")}
          >
            <Palette size={18} />
            品牌规范
          </button>
        </nav>
        <div className="nav-caption">
          最近项目{" "}
          <span>
            {workspace?.projects.filter((p) => !p.archived && !p.deleted)
              .length || 0}
          </span>
        </div>
        <label className="search">
          <Search size={14} />
          <input
            placeholder="搜索项目或对话"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <ProjectTree
          projects={workspace?.projects || []}
          current={current}
          activeSessionId={project?.activeSessionId}
          active={section === "project"}
          filter={filter}
          busy={busy}
          act={act}
          openProject={openProject}
          openSession={async (projectId, sessionId) => {
            try {
              await flushCurrentCanvas();
              selectedSessions.current.set(projectId, sessionId);
              const cached = projectCache.current.get(projectId);
              if (cached)
                projectCache.current.set(projectId, {
                  ...cached,
                  activeSessionId: sessionId,
                });
              await openProject(projectId);
              await refresh();
            } catch {}
          }}
          openArchives={() => {
            setSettingsPage("archives");
            setSection("settings");
          }}
        />
        <button
          className={"nav-item " + (section === "settings" ? "active" : "")}
          onClick={() => setSection("settings")}
        >
          <SettingsIcon size={17} />
          设置与连接
        </button>
        <button
          className="profile-button"
          aria-label="个人资料"
          onClick={() => {
            setSettingsPage("profile");
            setSection("settings");
          }}
        >
          <span className="user-avatar">
            {profile.avatar ? (
              <img src={profile.avatar} alt="个人头像" />
            ) : (
              profile.name.slice(0, 1)
            )}
          </span>
          <span>
            <b>{profile.name}</b>
            <small>我的工作空间</small>
          </span>
          <ChevronDown size={15} />
        </button>
      </aside>
      <main className="main-area">
        {error && (
          <div className="banner error" role="alert">
            {error}
            <button aria-label="关闭错误" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        {notice && (
          <div className="banner">
            {notice}
            <button aria-label="关闭提示" onClick={() => setNotice("")}>
              ×
            </button>
          </div>
        )}
        {section === "settings" ? (
          <SettingsCenter
            workspace={workspace}
            project={project}
            act={act}
            refresh={refresh}
            page={settingsPage}
            setPage={setSettingsPage}
            profile={profile}
            setProfile={setProfile}
            openProject={openProject}
            openFiles={(id) => {
              openProject(id);
              setTab("文件");
              setRight(true);
            }}
            close={() => setSection("project")}
          />
        ) : section === "materials" ? (
          <ProjectMaterials
            initialProjectId={materialsProjectId}
            act={act}
            workspace={workspace}
            openProject={(id) => {
              openProject(id);
              setTab("资料");
              setRight(true);
            }}
          />
        ) : section !== "project" ? (
          <Libraries
            key={section}
            type={section as LibraryType}
            workspace={workspace}
            project={project}
            act={act}
          />
        ) : !current ? (
          <WorkbenchHome
            projects={workspace?.projects || []}
            open={openProject}
            create={() => setCreating(true)}
            act={act}
          />
        ) : project?.kind === "canvas" ? (
          <div className="canvas-workspace">
            <header className="canvas-project-header">
              <div><small>灵感画布项目 · {project.name}</small><strong>{currentSession?.name || "选择或新建画布"}</strong></div>
              <button disabled={busy} onClick={() => run("session.create", { name: "灵感画布 " + (project.sessions.length + 1) })}><Plus size={15} />新建画布</button>
            </header>
            {currentSession ? <InspirationCanvas key={project.id + currentSession.id} projectId={project.id} sessionId={currentSession.id} name={profile.name} settings={() => { setSettingsPage("models"); setSection("settings"); }} /> : <div className="empty-card"><h2>还没有打开的画布</h2><p>从左侧选择画布，或新建一个画布开始创作。</p></div>}
          </div>
        ) : project?.projectMode === 'chat' ? (
          <ChatWorkspace key={project.id + project.activeSessionId} project={project} text={text} onText={value => {
            draftRevision.current.set(draftKey, (draftRevision.current.get(draftKey) || 0) + 1);
            setText(value);
          }} submit={submit} act={act} pending={pending} />
        ) : project ? (
          <div
            className={"project-workspace " + (!right ? "hide-inspector" : "")}
          >
            <section className="task-column">
              <header className="task-header">
                <div>
                  <span className="eyebrow">视觉制作项目</span>
                  <h1>{project.name}</h1>
                </div>
                <button
                  title={right ? "收起项目资料" : "打开项目资料"}
                  aria-label={right ? "收起项目资料侧栏" : "打开项目资料"}
                  aria-expanded={right}
                  onClick={() => setRight(!right)}
                >
                  {right ? (
                    <PanelRightClose size={19} />
                  ) : (
                    <PanelRightOpen size={19} />
                  )}
                </button>
              </header>
              <div className="task-status">
                <div>
                  <span className={"status-pill " + project.run.state}>
                    {states[project.run.state]}
                  </span>
                  <span>
                    {project.plan?.slots.length || 0} 个图位 ·{" "}
                    {Object.values(project.adopted).filter(Boolean).length}{" "}
                    已采用
                  </span>
                </div>
                <strong>
                  {project.run.label || "上传产品资料和图需，开始制作"}
                </strong>
                <TaskTiming project={project} />
                {project.run.goal && (
                  <p className="task-goal" title={project.run.goal}>
                    {project.run.goal}
                  </p>
                )}
                <div className="task-steps">
                  {["资料", "方案", "样图", "批量", "交付"].map((v, i) => (
                    <span
                      key={v}
                      className={
                        i === 0 ||
                        (i === 1 && project.plan) ||
                        (i === 2 && (hasPlan || currentSample)) ||
                        (i === 3 &&
                          (hasSample ||
                            (hasCurrentResults &&
                              [
                                "awaiting_review",
                                "completed",
                                "partial",
                              ].includes(project.run.state)))) ||
                        (i === 4 && project.run.deliveries?.length)
                          ? "done"
                          : ""
                      }
                    >
                      {i + 1}
                      <b>{v}</b>
                    </span>
                  ))}
                </div>
                <div className="actions">
                  {project.busy ? (
                    <button onClick={() => run("task.pause")}>
                      <Pause size={15} />
                      暂停任务
                    </button>
                  ) : (
                    <>
                      {planReady &&
                        !hasPlan &&
                        ["awaiting_plan", "intake"].includes(
                          project.run.state,
                        ) && (
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              run("task.confirmPlan", {
                                signature: project.planSignature,
                              })
                            }
                          >
                            确认方案并生成样图
                          </button>
                        )}
                      {hasPlan && !hasSample && currentSample && (
                        <button
                          className="primary"
                          disabled={busy || !currentSample.basic?.ok}
                          onClick={() =>
                            run("task.confirmSample", {
                              signature: project.planSignature,
                              jobId: currentSample.id,
                            })
                          }
                        >
                          确认样图并批量制作
                        </button>
                      )}
                      {["paused", "failed", "cancelled"].includes(
                        project.run.state,
                      ) && (
                        <button
                          disabled={busy}
                          onClick={() => run("task.resume")}
                        >
                          <RefreshCw size={15} />
                          恢复未完成项
                        </button>
                      )}
                      {project.plan && (
                        <button
                          onClick={() => {
                            setTab("方案");
                            setRight(true);
                          }}
                        >
                          查看完整方案
                        </button>
                      )}
                      {project.run.jobs.length > 0 && (
                        <button
                          disabled={
                            busy ||
                            !Object.values(project.adopted).some(Boolean)
                          }
                          onClick={() =>
                            run("delivery.export", { includeDocuments: true })
                          }
                        >
                          <Download size={15} />
                          导出采用结果
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="conversation">
                {!currentSession && (
                  <div className="empty-card">
                    <h2>新建或恢复一个对话</h2>
                    <p>
                      可在“全部项目与归档”恢复历史对话，项目资料与制作结果仍然保留。
                    </p>
                  </div>
                )}
                {!!currentSession && !project.sources.length && (
                  <div className="empty-card">
                    <Upload size={27} />
                    <h2>先放入这次制作的依据</h2>
                    <p>
                      右侧分别上传产品和图需。参考图、培训文档和自定义资料可以按需添加。
                    </p>
                    <small>上传只保存与解析资料，不会启动生图。</small>
                  </div>
                )}
                <ConversationHistory
                  key={project.id + project.activeSessionId}
                  project={project}
                  act={act}
                  busy={busy}
                  openJob={openJob}
                  onRevise={(job) => {
                    setRevisionTarget(job);
                    setText("返修这张图片：");
                  }}
                />
              </div>
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                {revisionTarget && (
                  <div className="revision-target">
                    修改：{revisionTarget.snapshot.slot.title}
                    <button
                      type="button"
                      onClick={() => setRevisionTarget(undefined)}
                      aria-label="清除返修对象"
                    >
                      ×
                    </button>
                  </div>
                )}
                <div className="composer-context">
                  <button
                    type="button"
                    className="composer-attach"
                    aria-label="上传制作资料"
                    title="上传制作资料"
                    onClick={() => {
                      setTab("资料");
                      setRight(true);
                    }}
                  >
                    <Plus size={19} />
                  </button>
                </div>
                <textarea
                  aria-label="任务要求"
                  disabled={!currentSession}
                  placeholder="输入消息，Enter 发送 · Shift+Enter 换行"
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.nativeEvent.keyCode !== 229
                    ) {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                  value={text}
                  onChange={(e) => {
                    draftRevision.current.set(
                      draftKey,
                      (draftRevision.current.get(draftKey) || 0) + 1,
                    );
                    setText(e.target.value);
                  }}
                />
                <div className="composer-bottom">
                  <span>
                    {project.busy
                      ? "任务正在执行，文件持续保存"
                      : "方案确认、样图确认后才自动推进制作"}
                  </span>
                  <button
                    className="primary send"
                    aria-label="发送任务"
                    disabled={busy || !currentSession || !text.trim()}
                  >
                    <ArrowRight size={19} />
                  </button>
                </div>
              </form>
            </section>
            {right && (
              <ProjectSidebar
                key={project.id}
                project={project}
                workspace={workspace}
                tab={tab}
                setTab={setTab}
                file={file}
                setFile={setFile}
                jobId={jobId}
                setJobId={setJobId}
                slotId={slotId}
                setSlotId={setSlotId}
                openFile={openFile}
                act={act}
                busy={busy}
                onClose={() => setRight(false)}
                onBrand={() => setSection("brands")}
                onMaterials={() => {
                  setMaterialsProjectId(project.id);
                  setSection("materials");
                }}
                onModels={() => {
                  setSettingsPage("models");
                  setSection("settings");
                }}
              />
            )}
          </div>
        ) : (
          <div className="loading">正在读取项目…</div>
        )}
        {creating && (
          <NewProjectDialog close={() => setCreating(false)} act={act} />
        )}
        <Updates />
      </main>
    </div>
  );
}
export function Thumb({
  projectId,
  fileId,
  alt = "实际生成图片",
  onLoad,
}: {
  projectId: string;
  fileId: string;
  alt?: string;
  onLoad?: () => void;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    api
      .call<FileResult>("file.read", { projectId, fileId })
      .then((r) => {
        if (active) setSrc(r.source || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projectId, fileId]);
  return src ? (
    <img src={src} alt={alt} loading="lazy" onLoad={onLoad} />
  ) : (
    <span className="muted">读取图片…</span>
  );
}
