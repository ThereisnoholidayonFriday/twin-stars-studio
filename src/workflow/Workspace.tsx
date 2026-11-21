import { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  FolderOpen,
  Files,
  BookOpen,
  Palette,
  Settings as SettingsIcon,
  ArrowUp,
  Upload,
  PanelRightClose,
  PanelRightOpen,
  Check,
  Pause,
  Download,
  RefreshCw,
  ChevronRight,
  Image as ImageIcon,
  Search,
} from "lucide-react";
import { api, uploads, download, states } from "./api";
import type {
  Action,
  Project,
  Workspace,
  FileResult,
  ProjectFile,
  Job,
  Role,
  LibraryType,
} from "./types";
import { Inspector } from "./inspector";
import { Preferences, Libraries, Updates } from "./panels";
const roles: Record<Role, string> = {
  product: "产品资料",
  requirements: "图需 / 已有方案",
  reference: "参考图",
  training: "培训文档",
  custom: "自定义资料",
};
export type Dispatch = (
  action: Action,
  input?: Record<string, unknown>,
) => Promise<unknown>;
export default function Studio() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [project, setProject] = useState<Project>();
  const [current, setCurrent] = useState("");
  const currentRef = useRef(current);
  const refreshSequence = useRef(0);
  currentRef.current = current;
  const [section, setSection] = useState("project");
  const [right, setRight] = useState(true);
  const [tab, setTab] = useState("资料");
  const [file, setFile] = useState<FileResult>();
  const [jobId, setJobId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState("set");
  const [intent, setIntent] = useState("analyze");
  const [scope, setScope] = useState("slot");
  const [generate, setGenerate] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [name, setName] = useState("");
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const id = currentRef.current;
    const [w, p] = await Promise.all([
      api.call<Workspace>("workspace.list"),
      id ? api.call<Project>("project.get", { projectId: id }) : undefined,
    ]);
    if (sequence !== refreshSequence.current) return;
    setWorkspace(w);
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
    setSelected([]);
    setIntent("analyze");
    if (current) void refresh().catch((e) => setError(e.message));
    else setProject(undefined);
  }, [current, refresh]);
  useEffect(() => {
    if (!project?.plan) return;
    const visible = new Set(
      project.plan.slots.map((slot) => {
        const jobs = project.run.jobs.filter((j) => j.slotId === slot.id);
        return (
          [...jobs]
            .reverse()
            .find((j) => j.signature === project.signatures[slot.id])?.id ||
          jobs.at(-1)?.id
        );
      }),
    );
    setSelected((previous) => {
      const next = previous.filter((id) => visible.has(id));
      return next.length === previous.length ? previous : next;
    });
  }, [project]);
  const act: Dispatch = async (action, input = {}) => {
    setPending(true);
    setError("");
    try {
      const result = await api.call<Record<string, unknown>>(action, {
        projectId: current,
        ...input,
      });
      if (result?.data && result?.name)
        download(String(result.data), String(result.name));
      if (result?.path) setNotice("已保存到 " + result.path);
      if (
        ["project.create", "project.reuse", "workspace.import"].includes(action)
      ) {
        setCurrent(String(result.id));
        setSection("project");
      }
      await refresh();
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
  const submit = async () => {
    if (!text.trim()) return;
    try {
      await act(
        intent === "analyze"
          ? "task.submit"
          : intent === "revise"
            ? "task.revise"
            : intent === "document"
              ? "task.document"
              : "task.chat",
        {
          text,
          mode,
          scope,
          slotIds: slotId ? [slotId] : [],
          generate,
          baseJobId: jobId || undefined,
          fileId: file?.file.id,
          expectedVersion: file?.file.versions.at(-1)?.id,
        },
      );
      setText("");
    } catch {}
  };
  const busy = pending || !!project?.busy;
  const currentSession = project?.sessions.find(
    (s) => s.id === project.activeSessionId,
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
    <div className="studio-shell">
      <aside className="sidebar">
        <div className="wordmark">
          <span className="brand-mark">✳</span>
          <div>
            Twin Stars<small>STUDIO</small>
          </div>
        </div>
        <button
          className="new-project"
          onClick={() => {
            setCurrent("");
            setSection("project");
            setName("");
          }}
        >
          <Plus size={17} />
          新建项目
        </button>
        <div className="nav-caption">工作空间</div>
        {(
          [
            ["project", "项目", FolderOpen],
            ["assets", "资产库", Files],
            ["brands", "品牌库", Palette],
            ["prompts", "提示词库", BookOpen],
            ["skills", "Skill", BookOpen],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            className={"nav-item " + (section === id ? "active" : "")}
            onClick={() => setSection(id)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
        <div className="nav-caption">
          最近项目{" "}
          <span>
            {workspace?.projects.filter((p) => !p.archived).length || 0}
          </span>
        </div>
        <label className="search">
          <Search size={14} />
          <input
            placeholder="搜索项目"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <div className="project-list">
          {workspace?.projects
            .filter((p) => !p.archived && p.name.includes(filter))
            .map((p) => (
              <button
                className={
                  "project-item " +
                  (current === p.id && section === "project" ? "selected" : "")
                }
                key={p.id}
                onClick={() => {
                  setCurrent(p.id);
                  setSection("project");
                }}
              >
                <span>{p.name}</span>
                <small>
                  <i className={"state-dot " + p.state} />
                  {states[p.state] || p.state}
                  {p.slots ? " · " + p.slots + " 图" : ""}
                </small>
              </button>
            ))}
        </div>
        <button
          className={"nav-item " + (section === "settings" ? "active" : "")}
          onClick={() => setSection("settings")}
        >
          <SettingsIcon size={17} />
          设置与恢复
        </button>
        <div className="sidebar-foot">资料与制作结果保存在本机</div>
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
          <Preferences workspace={workspace} act={act} refresh={refresh} />
        ) : section !== "project" ? (
          <Libraries
            type={section as LibraryType}
            workspace={workspace}
            project={project}
            act={act}
          />
        ) : !current ? (
          <div className="welcome">
            <p className="eyebrow">从资料开始，到成套交付</p>
            <h1>建立下一次视觉制作</h1>
            <p>
              上传产品和图需，形成可编辑的方案与提示词。
              <br />
              在方案和样图确认后，继续完成整套图片。
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run("project.create", { name: name || "新的视觉项目" });
              }}
            >
              <label>
                项目名称
                <input
                  autoFocus
                  placeholder="例如：户外家具 · 秋季商品图"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button className="primary" disabled={pending}>
                创建项目 <ChevronRight size={16} />
              </button>
            </form>
            <div className="welcome-flow">
              资料 <ChevronRight /> 方案确认 <ChevronRight /> 样图确认{" "}
              <ChevronRight /> 制作与交付
            </div>
            <label className="text-upload">
              导入项目资料包
              <input
                type="file"
                accept=".zip"
                onChange={async (e) => {
                  if (e.target.files?.length) {
                    const [f] = await uploads(e.target.files);
                    run("workspace.import", f);
                    e.target.value = "";
                  }
                }}
              />
            </label>
          </div>
        ) : project ? (
          <div
            className={"project-workspace " + (!right ? "hide-inspector" : "")}
          >
            <section className="task-column">
              <header className="task-header">
                <div>
                  <span className="eyebrow">视觉制作项目</span>
                  <h1>{project.name}</h1>
                  <details className="project-menu">
                    <summary>项目操作</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const values = new FormData(e.currentTarget);
                        run("project.rename", { name: values.get("name") });
                      }}
                    >
                      <input
                        name="name"
                        aria-label="项目名称"
                        defaultValue={project.name}
                        key={project.id + project.name}
                      />
                      <button disabled={busy}>重命名</button>
                    </form>
                    <button
                      disabled={busy}
                      onClick={() => run("project.archive")}
                    >
                      归档项目
                    </button>
                    <button disabled={busy} onClick={() => run("task.cancel")}>
                      取消当前任务并保留文件
                    </button>
                  </details>
                </div>
                <button
                  title={right ? "收起详情" : "打开详情"}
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
                {project.run.goal && <p>{project.run.goal}</p>}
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
                <div className="session-bar">
                  <select
                    aria-label="会话"
                    disabled={busy}
                    value={project.activeSessionId}
                    onChange={(e) =>
                      run("session.select", { sessionId: e.target.value })
                    }
                  >
                    {project.sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run("session.create", {
                        name: "新会话 " + (project.sessions.length + 1),
                      })
                    }
                  >
                    <Plus size={14} />
                    会话
                  </button>
                  <span>同一项目共享制作文件</span>
                </div>
                {!project.sources.length && (
                  <div className="empty-card">
                    <Upload size={27} />
                    <h2>先放入这次制作的依据</h2>
                    <p>
                      右侧分别上传产品和图需。参考图、培训文档和自定义资料可以按需添加。
                    </p>
                    <small>上传只保存与解析资料，不会启动生图。</small>
                  </div>
                )}
                {currentSession?.messages.map((m) => (
                  <article key={m.id} className={"message " + m.role}>
                    <div className="message-label">
                      {m.role === "user" ? "你" : "Twin Stars"}
                      <time>
                        {new Date(m.at).toLocaleTimeString("zh-CN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                    <div>{m.text}</div>
                  </article>
                ))}
                {!!project.run.gaps.length && (
                  <div className="result-card">
                    <h3>需要补充的资料</h3>
                    <ul>
                      {project.run.gaps.map((g, i) => (
                        <li key={i}>{g}</li>
                      ))}
                    </ul>
                    <p>补充资料或在下方说明后，选择“分析并制定方案”继续。</p>
                  </div>
                )}
                {!!project.run.jobs.length && (
                  <div className="result-card">
                    <div className="section-heading">
                      <h3>制作结果</h3>
                      <span>{selected.length} 项已选</span>
                    </div>
                    <div className="result-grid">
                      {project.plan?.slots.map((slot) => {
                        const jobs = project.run.jobs.filter(
                            (j) => j.slotId === slot.id,
                          ),
                          job =
                            [...jobs]
                              .reverse()
                              .find(
                                (j) =>
                                  j.signature === project.signatures[slot.id],
                              ) || jobs.at(-1);
                        return (
                          job && (
                            <div
                              className={
                                "image-card " +
                                (selected.includes(job.id) ? "checked" : "")
                              }
                              key={slot.id}
                            >
                              <label className="image-select">
                                <input
                                  type="checkbox"
                                  aria-label={"选择 " + slot.title}
                                  checked={selected.includes(job.id)}
                                  onChange={(e) =>
                                    setSelected(
                                      e.target.checked
                                        ? [...selected, job.id]
                                        : selected.filter(
                                            (id) => id !== job.id,
                                          ),
                                    )
                                  }
                                />
                                {slot.title}
                              </label>
                              <button
                                className="image-preview"
                                onClick={() => openJob(job)}
                              >
                                {job.fileId ? (
                                  <Thumb
                                    projectId={current}
                                    fileId={job.fileId}
                                  />
                                ) : (
                                  <ImageIcon size={32} />
                                )}
                              </button>
                              <div className="image-card-foot">
                                <span>
                                  {project.adopted[slot.id] === job.id
                                    ? "已采用"
                                    : job.status === "completed"
                                      ? job.review?.status === "pass"
                                        ? "未发现问题"
                                        : job.review?.status === "issues"
                                          ? "发现问题"
                                          : "无法判断"
                                      : (
                                          {
                                            failed: "生成失败",
                                            unknown: "结果待核对",
                                            recoverable: "等待恢复结果",
                                            checking: "复核待完成",
                                            submitting: "正在生成",
                                          } as Record<string, string>
                                        )[job.status] || job.status}
                                </span>
                                <small>{jobs.length} 个版本</small>
                              </div>
                              {job.signature !==
                                project.signatures[slot.id] && (
                                <small className="warning">
                                  依据已变化，需重新核对
                                </small>
                              )}
                            </div>
                          )
                        );
                      })}
                    </div>
                    <div className="actions">
                      <button
                        disabled={busy || !selected.length}
                        onClick={() =>
                          run("image.decide", {
                            jobIds: selected,
                            decision: "adopt",
                          })
                        }
                      >
                        <Check size={15} />
                        采用选中项
                      </button>
                      <button
                        disabled={busy || !selected.length}
                        onClick={() =>
                          run("image.decide", {
                            jobIds: selected,
                            decision: "reject",
                          })
                        }
                      >
                        退回选中项
                      </button>
                      <button
                        disabled={busy || selected.length !== 1}
                        onClick={() => {
                          const j = project.run.jobs.find(
                            (j) => j.id === selected[0],
                          );
                          if (j) {
                            openJob(j);
                            setIntent("revise");
                            setScope("slot");
                            setGenerate(true);
                          }
                        }}
                      >
                        返修选中项
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                <div className="composer-context">
                  <select
                    aria-label="本次操作"
                    value={intent}
                    onChange={(e) => setIntent(e.target.value)}
                  >
                    <option value="analyze">分析并制定方案</option>
                    <option value="revise">修改方案 / 返修</option>
                    <option value="document">修改当前文档</option>
                    <option value="chat">讨论，不修改文件</option>
                  </select>
                  {intent === "analyze" ? (
                    <select
                      aria-label="任务模式"
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                    >
                      <option value="set">完整制作</option>
                      <option value="documents">只出方案与提示词</option>
                      <option value="single">单图制作</option>
                    </select>
                  ) : intent === "revise" ? (
                    <>
                      <select
                        aria-label="修改范围"
                        value={scope}
                        onChange={(e) => setScope(e.target.value)}
                      >
                        <option value="slot">当前图位</option>
                        <option value="global">整套风格</option>
                        <option value="add">新增图位 / 变体</option>
                      </select>
                      {scope === "slot" && (
                        <select
                          aria-label="目标图位"
                          value={slotId}
                          onChange={(e) => setSlotId(e.target.value)}
                        >
                          <option value="">请选择图位</option>
                          {project.plan?.slots.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      )}
                      <label>
                        <input
                          type="checkbox"
                          checked={generate}
                          disabled={
                            scope !== "slot" || project.run.mode === "documents"
                          }
                          onChange={(e) => setGenerate(e.target.checked)}
                        />
                        保存后返修
                      </label>
                    </>
                  ) : intent === "document" ? (
                    <span>
                      {file?.file.name || "请在右侧选择工作文档"} ·{" "}
                      {file?.file.versions.length || 0} 版
                    </span>
                  ) : null}
                </div>
                <textarea
                  aria-label="任务要求"
                  placeholder={
                    intent === "analyze"
                      ? "描述本次目标，例如：按上传图需制作六张商品图。"
                      : intent === "revise"
                        ? "明确要改变的内容；未选定图位保持不变。"
                        : "输入本次要求…"
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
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
                    disabled={
                      busy ||
                      !text.trim() ||
                      (intent === "revise" && scope === "slot" && !slotId) ||
                      (intent === "document" && (!file || file.readonly))
                    }
                  >
                    <ArrowUp size={19} />
                  </button>
                </div>
              </form>
            </section>
            {right && (
              <aside className="inspector">
                <div className="inspector-tabs">
                  {["资料", "方案", "图需", "图片", "文件"].map((t) => (
                    <button
                      key={t}
                      className={tab === t ? "active" : ""}
                      onClick={() => setTab(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {tab === "资料" ? (
                  <div className="inspector-body">
                    <h2>制作依据</h2>
                    <p className="muted">文件将复制到项目并保存原件。</p>
                    {(Object.entries(roles) as [Role, string][]).map(
                      ([role, label]) => (
                        <section className="upload-section" key={role}>
                          <div className="section-heading">
                            <h3>{label}</h3>
                            <small>
                              {["product", "requirements"].includes(role)
                                ? "必需"
                                : "可选"}
                            </small>
                          </div>
                          <label
                            className={
                              "upload-zone " + (busy ? "disabled" : "")
                            }
                          >
                            <Upload size={18} />
                            <span>点击上传或拖入文件</span>
                            <input
                              type="file"
                              multiple
                              disabled={busy}
                              aria-label={"上传" + label}
                              onChange={async (e) => {
                                const input = e.currentTarget;
                                if (input.files?.length) {
                                  const files = await uploads(input.files);
                                  run("files.import", { role, files });
                                  input.value = "";
                                }
                              }}
                            />
                          </label>
                          {project.files
                            .filter(
                              (f) => f.kind === "original" && f.role === role,
                            )
                            .map((f) => (
                              <div className="source-row" key={f.id}>
                                <button onClick={() => void openFile(f)}>
                                  <Files size={15} />
                                  <span>{f.label || f.name}</span>
                                </button>
                                <small>
                                  {project.sources.find(
                                    (s) => s.fileId === f.id,
                                  )?.status === "ready"
                                    ? "已就绪"
                                    : "读取待处理"}
                                </small>
                              </div>
                            ))}
                        </section>
                      ),
                    )}
                    {!!project.bindings.length && (
                      <section>
                        <h3>本次引用</h3>
                        {project.bindings.map((b) => (
                          <p key={b.id + b.version}>
                            {b.name} · v{b.version}
                          </p>
                        ))}
                      </section>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        run("project.models", {
                          models: workspace?.settings.defaults,
                        })
                      }
                    >
                      采用当前默认模型配置
                    </button>
                  </div>
                ) : (
                  <Inspector
                    key={project.id}
                    tab={tab}
                    project={project}
                    file={file}
                    setFile={setFile}
                    jobId={jobId}
                    setJobId={setJobId}
                    slotId={slotId}
                    setSlotId={setSlotId}
                    openFile={openFile}
                    act={act}
                    busy={busy}
                  />
                )}
                <footer className="project-tools">
                  <button
                    disabled={busy}
                    onClick={() => run("project.open")}
                    title="打开项目文件夹"
                  >
                    <FolderOpen size={16} />
                  </button>
                  <button disabled={busy} onClick={() => run("project.export")}>
                    备份项目
                  </button>
                  <button disabled={busy} onClick={() => run("project.reuse")}>
                    复用为新任务
                  </button>
                </footer>
              </aside>
            )}
          </div>
        ) : (
          <div className="loading">正在读取项目…</div>
        )}
        <Updates />
      </main>
    </div>
  );
}
export function Thumb({
  projectId,
  fileId,
}: {
  projectId: string;
  fileId: string;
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
    <img src={src} alt="实际生成图片" loading="lazy" />
  ) : (
    <span className="muted">读取图片…</span>
  );
}
