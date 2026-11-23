import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Cpu,
  LockKeyhole,
  RefreshCw,
  Settings2,
  Sparkles,
  Users,
} from "lucide-react";
import { api, states } from "./api";
import { Preferences, Updates } from "./panels";
import type { Dispatch } from "./Workspace";
import type { PersonalProfile, Project, Settings, Workspace } from "./types";
import { SkillSettings } from "./SkillSettings";
import { TreeActions, itemState } from "./ProjectTree";

export const settingsSections = [
  ["profile", "个人资料", Users],
  ["models", "模型服务", Cpu],
  ["project", "项目", Settings2],
  ["skills", "Skill 管理", Sparkles],
  ["updates", "版本与更新", RefreshCw],
  ["archives", "全部项目与归档", BookOpen],
] as const;
export type SettingsPage = (typeof settingsSections)[number][0];

export function SettingsCenter({
  workspace,
  project,
  act,
  refresh,
  page,
  setPage,
  profile,
  setProfile,
  openProject,
  openFiles,
  close,
}: {
  workspace?: Workspace;
  project?: Project;
  act: Dispatch;
  refresh: () => Promise<void>;
  page: SettingsPage;
  setPage: (page: SettingsPage) => void;
  profile: PersonalProfile;
  setProfile: (profile: PersonalProfile) => void;
  openProject: (id: string) => void;
  openFiles: (id: string) => void;
  close: () => void;
}) {
  const [directoryStatus, setDirectoryStatus] = useState("active");
  const HeadingIcon = settingsSections.find(([id]) => id === page)![2];
  return (
    <div className="settings-shell">
      <aside className="settings-nav">
        <button className="settings-workspace-back" onClick={close}>
          <ArrowLeft size={15} />
          工作空间
        </button>
        <h1 className="settings-nav-title">设置</h1>
        <button
          className="settings-profile-card"
          onClick={() => setPage("profile")}
        >
          <span className="user-avatar">
            {profile.avatar ? (
              <img src={profile.avatar} alt="" />
            ) : (
              profile.name.slice(0, 1)
            )}
          </span>
          <span>
            <strong>{profile.name}</strong>
            <small>个人资料</small>
          </span>
          <ChevronRight size={15} />
        </button>
        <nav aria-label="设置导航">
          {settingsSections
            .filter(([id]) => id !== "profile")
            .map(([id, label, Icon]) => (
              <button
                key={id}
                className={
                  "settings-nav-item setting-" +
                  id +
                  " " +
                  (page === id ? "is-active" : "")
                }
                aria-current={page === id ? "page" : undefined}
                onClick={() => setPage(id)}
              >
                <span className="settings-icon">
                  <Icon size={17} />
                </span>
                <span>{label}</span>
                <ChevronRight size={14} />
              </button>
            ))}
        </nav>
        <button className="settings-back" onClick={close}>
          <ArrowLeft size={16} />
          返回项目
        </button>
      </aside>
      <div className="settings-main">
        <div className="settings-topbar">
          <button onClick={close}>完成</button>
        </div>
        <div className="settings-content">
          <header className="settings-page-heading">
            <span className={"settings-hero-icon setting-" + page}>
              <HeadingIcon size={25} />
            </span>
            <div>
              <h1>{settingsSections.find(([id]) => id === page)?.[1]}</h1>
              <p>
                {page === "models"
                  ? "让每个模型，都发挥它的能力。"
                  : page === "skills"
                    ? "安装自己的技能，为项目选择合适的工作方法。"
                    : "管理你的工作空间与制作偏好。"}
              </p>
            </div>
            <span className="settings-local">
              <LockKeyhole size={12} />
              配置保存在本机
            </span>
          </header>
          {page === "profile" && (
            <ProfileForm profile={profile} onSave={setProfile} />
          )}
          {/* Keep model drafts mounted while moving between settings sections. */}
          <div hidden={page !== "models" && page !== "project"}>
            {page === "project" && (
              <ProjectPreferences
                project={project}
                workspace={workspace}
                act={act}
                openProject={openFiles}
              />
            )}
            <Preferences
              workspace={workspace}
              act={act}
              refresh={refresh}
              page={page === "project" ? "project" : "models"}
            />
          </div>
          {page === "skills" && (
            <SkillSettings
              openProject={openProject}
              workspace={workspace}
              project={project}
              act={act}
            />
          )}
          {page === "updates" && <Updates settings />}
          {page === "archives" && (
            <div className="settings-section project-directory">
              <nav className="project-directory-state" aria-label="项目状态">
                {(
                  [
                    ["active", "使用中"],
                    ["archived", "已归档"],
                    ["deleted", "回收站"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    className={directoryStatus === value ? "active" : ""}
                    aria-pressed={directoryStatus === value}
                    onClick={() => setDirectoryStatus(value)}
                  >
                    {label}{" "}
                    {workspace?.projects.filter((p) => itemState(p) === value)
                      .length || 0}
                  </button>
                ))}
              </nav>
              {!workspace?.projects.length && (
                <p className="muted">
                  还没有项目。新建项目后，可在这里查看和恢复归档。
                </p>
              )}
              {workspace?.projects
                .filter((p) => itemState(p) === directoryStatus)
                .map((p) => (
                  <div className="project-directory-row" key={p.id}>
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {p.deleted
                          ? "回收站"
                          : p.archived
                            ? "已归档"
                            : states[p.state] || p.state}
                        {p.slots ? ` · ${p.slots} 图` : ""}
                      </small>
                    </div>
                    {p.archived || p.deleted ? (
                      <button
                        onClick={() =>
                          void act("project.status", {
                            projectId: p.id,
                            status: "active",
                          }).catch(() => {})
                        }
                      >
                        恢复项目
                      </button>
                    ) : (
                      <button onClick={() => openProject(p.id)}>
                        打开项目
                      </button>
                    )}
                    <TreeActions
                      item={p}
                      projectId={p.id}
                      kind="project"
                      act={act}
                      disabled={false}
                    />
                  </div>
                ))}
              <section className="conversation-directory" aria-label="对话管理">
                <h2>对话</h2>
                {workspace?.projects.flatMap((p) =>
                  (p.sessions || [])
                    .filter((s) => itemState(s) === directoryStatus)
                    .map((s) => (
                      <div className="project-directory-row" key={p.id + s.id}>
                        <div>
                          <strong>{s.name}</strong>
                          <small>
                            {p.name}
                            {p.deleted
                              ? " · 项目在回收站"
                              : p.archived
                                ? " · 项目已归档"
                                : ""}
                          </small>
                        </div>
                        {itemState(s) !== "active" ? (
                          <button
                            onClick={() =>
                              void act("session.status", {
                                projectId: p.id,
                                sessionId: s.id,
                                status: "active",
                              }).catch(() => {})
                            }
                          >
                            恢复对话
                          </button>
                        ) : (
                          <button
                            disabled={itemState(p) !== "active"}
                            onClick={() =>
                              void act("session.select", {
                                projectId: p.id,
                                sessionId: s.id,
                              })
                                .then(() => openProject(p.id))
                                .catch(() => {})
                            }
                          >
                            打开对话
                          </button>
                        )}
                        <TreeActions
                          item={s}
                          projectId={p.id}
                          kind="session"
                          act={act}
                          disabled={false}
                        />
                      </div>
                    )),
                )}
                {!workspace?.projects.some((p) =>
                  p.sessions?.some((s) => itemState(s) === directoryStatus),
                ) && <p className="muted">这里暂无对话。</p>}
              </section>
              {!!workspace?.projects.length &&
                !workspace.projects.some(
                  (p) => itemState(p) === directoryStatus,
                ) && <p className="muted">这里暂无项目。</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileForm({
  profile,
  onSave,
}: {
  profile: PersonalProfile;
  onSave: (profile: PersonalProfile) => void;
}) {
  const [draft, setDraft] = useState(profile);
  useEffect(() => setDraft(profile), [profile]);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="settings-section personal-profile"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setNotice("");
        try {
          const saved = await api.call<PersonalProfile>("profile.save", draft);
          onSave(saved);
          setDraft(saved);
          setNotice("已保存个人资料");
        } catch (error) {
          setNotice((error as Error).message);
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="profile-avatar-editor">
        <div className="profile-avatar">
          {draft.avatar ? (
            <img src={draft.avatar} alt="个人头像" />
          ) : (
            draft.name.slice(0, 1) || "我"
          )}
        </div>
        <label className="button">
          上传头像
          <input
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="上传个人头像"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 5 * 1024 * 1024) {
                setNotice("请选择 5 MB 以内的图片");
                return;
              }
              try {
                const bitmap = await createImageBitmap(file);
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 192;
                const edge = Math.min(bitmap.width, bitmap.height);
                canvas
                  .getContext("2d")!
                  .drawImage(
                    bitmap,
                    (bitmap.width - edge) / 2,
                    (bitmap.height - edge) / 2,
                    edge,
                    edge,
                    0,
                    0,
                    192,
                    192,
                  );
                bitmap.close();
                setDraft((prev) => ({
                  ...prev,
                  avatar: canvas.toDataURL("image/png"),
                }));
                setNotice("");
              } catch {
                setNotice("无法读取此图片，请选择 PNG、JPG 或 WebP");
              }
            }}
          />
        </label>
        {draft.avatar && (
          <button
            type="button"
            onClick={() => setDraft({ ...draft, avatar: "" })}
          >
            移除头像
          </button>
        )}
      </div>
      <label>
        姓名
        <input
          required
          aria-label="个人姓名"
          maxLength={60}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </label>
      <label>
        个人简介
        <textarea
          aria-label="个人简介"
          maxLength={400}
          rows={4}
          value={draft.bio}
          onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
        />
      </label>
      <button className="primary" disabled={saving || !draft.name.trim()}>
        保存个人资料
      </button>
      {notice && (
        <p className="note" role="status">
          {notice}
        </p>
      )}
    </form>
  );
}

export function ProjectPreferences({
  project,
  workspace,
  act,
  openProject,
  disabled = false,
}: {
  project?: Project;
  workspace?: Workspace;
  act: Dispatch;
  openProject: (id: string) => void;
  disabled?: boolean;
}) {
  const [models, setModels] = useState<Settings["defaults"]>({
    analysis: "",
    vision: "",
    image: "",
  });
  const [notice, setNotice] = useState("");
  const modelVersion = JSON.stringify(project?.run.modelIds);
  useEffect(() => {
    if (project)
      setModels({
        analysis: project.run.modelIds.analysis || "",
        vision: project.run.modelIds.vision || "",
        image: project.run.modelIds.image || "",
      } as Settings["defaults"]);
    setNotice("");
  }, [project?.id, modelVersion]);
  if (!project)
    return (
      <section className="settings-section">
        <p>打开一个项目后，可在这里管理模型分工、规则与来源。</p>
      </section>
    );
  return (
    <section className="settings-section">
      <h2>{project.name}</h2>
      <p className="muted">
        任务使用本次确认的模型配置；更换模型后，制作方案需要重新确认。
      </p>
      <details open>
        <summary>模型分工（可选覆盖）</summary>
        <div className="three-fields">
          {(["analysis", "vision", "image"] as const).map((role) => (
            <label key={role}>
              {
                {
                  analysis: "资料分析与方案",
                  vision: "视觉读取 / OCR / 复核",
                  image: "图片生成与修改",
                }[role]
              }
              <select
                value={models[role]}
                onChange={(e) =>
                  setModels({ ...models, [role]: e.target.value })
                }
              >
                <option value="">使用默认模型</option>
                {workspace?.settings.models
                  .filter((m) =>
                    m.capabilities.includes(
                      role === "analysis" ? "text" : role,
                    ),
                  )
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.modelId}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        <button
          disabled={disabled || project.busy}
          onClick={async () => {
            try {
              await act("project.models", {
                models: Object.fromEntries(
                  Object.entries(models).map(([k, v]) => [
                    k,
                    v ||
                      workspace?.settings.defaults[
                        k as keyof Settings["defaults"]
                      ] ||
                      "",
                  ]),
                ),
              });
              setNotice("项目模型配置已保存");
            } catch {}
          }}
        >
          保存项目模型分工
        </button>
      </details>
      <details>
        <summary>规则文档与来源</summary>
        <p>在项目中编辑工作文档、查看资料来源和恢复文件历史版本。</p>
        <button onClick={() => openProject(project.id)}>打开项目文件</button>
      </details>
      <details>
        <summary>执行记录与来源</summary>
        {project.run.events.map((event, i) => (
          <p key={i}>
            {new Date(event.at).toLocaleString()} · {event.label}
          </p>
        ))}
      </details>
      {notice && (
        <p className="note" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
