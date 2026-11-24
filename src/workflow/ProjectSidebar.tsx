import { ResizeHandle } from "./interaction";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Files,
  FolderOpen,
  Images,
  Palette,
  Plus,
  Settings2,
  Table2,
  Upload,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { AttachmentCard } from "./AttachmentCards";
import { uploads } from "./api";
import { Inspector } from "./inspector";
import { ProjectPreferences } from "./settings";

import type { Dispatch } from "./Workspace";
import type {
  FileResult,
  Project,
  ProjectFile,
  Role,
  Workspace,
} from "./types";
import "./project-sidebar.css";

type Props = {
  project: Project;
  workspace?: Workspace;
  tab: string;
  setTab: (tab: string) => void;
  file?: FileResult;
  setFile: (file: FileResult) => void;
  jobId: string;
  setJobId: (id: string) => void;
  slotId: string;
  setSlotId: (id: string) => void;
  openFile: (file: ProjectFile) => Promise<void>;
  act: Dispatch;
  busy: boolean;
  onClose: () => void;
  onBrand: () => void;
  onMaterials: () => void;
  onModels: () => void;
};

const roleLabels: Record<Role, string> = {
  product: "产品资料",
  requirements: "图需 / 已有方案",
  reference: "参考图",
  training: "培训文档",
  custom: "自定义资料",
};

function RailRow({
  icon,
  title,
  detail,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button className="project-rail-row" onClick={onClick}>
      {icon}
      <span>
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function UploadGroup({
  role,
  project,
  busy,
  act,
  openFile,
  onError,
}: {
  role: Role;
  project: Project;
  busy: boolean;
  act: Dispatch;
  openFile: Props["openFile"];
  onError: (error: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const label = roleLabels[role];
  const files = project.files.filter(
    (f) =>
      f.kind === "original" &&
      f.role === role &&
      !f.archived &&
      !f.deleted &&
      !f.superseded,
  );
  const disabled = busy || uploading;
  const importFiles = async (input: FileList) => {
    if (disabled || !input.length) return;
    setUploading(true);
    onError("");
    try {
      await act("files.import", {
        projectId: project.id,
        role,
        files: await uploads(input),
      });
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className={"project-rail-upload " + (open ? "is-open" : "")}>
      <button
        className="project-rail-row"
        aria-expanded={open}
        aria-controls={`project-upload-${role}`}
        onClick={() => setOpen(!open)}
      >
        {role === "product" ? (
          <FolderOpen size={19} />
        ) : role === "reference" ? (
          <Images size={19} />
        ) : (
          <FileText size={19} />
        )}
        <span>
          <strong>{label}</strong>
          <small>
            {files.length
              ? `${files.length} 个文件 · 查看或继续上传`
              : role === "product" || role === "requirements"
                ? "必需 · 点击上传"
                : "可选 · 点击添加"}
          </small>
        </span>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open && (
        <div
          className="project-rail-upload-content"
          id={`project-upload-${role}`}
        >
          <label
            className={
              "upload-zone " +
              (disabled ? "disabled " : "") +
              (dragging ? "is-dragging" : "")
            }
            onDragOver={(event) => {
              event.preventDefault();
              if (!disabled) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void importFiles(event.dataTransfer.files);
            }}
          >
            <Upload size={17} />
            <span>{uploading ? "正在导入…" : "点击上传或拖入文件"}</span>
            <input
              type="file"
              multiple
              disabled={disabled}
              aria-label={"上传" + label}
              onChange={(event) => {
                const input = event.currentTarget;
                if (input.files?.length) void importFiles(input.files);
                input.value = "";
              }}
            />
          </label>
          <div className="attachment-strip" aria-label={label + "文件"}>
            {files.map((file) => (
              <AttachmentCard
                key={file.id}
                file={file}
                compact={!file.mime.startsWith("image/")}
                project={project}
                onOpen={() => void openFile(file)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectSidebar(props: Props) {
  const rail = useRef<HTMLElement>(null);
  const [railWidth, setRailWidth] = useState(() => {
    try {
      return Number(localStorage.getItem("twin-rail-width")) || 400;
    } catch {
      return 400;
    }
  });
  const resizeRail = (requested: number) => {
    const available =
      rail.current?.parentElement?.clientWidth || window.innerWidth;
    const max = Math.max(
      320,
      Math.min(800, available - (window.innerWidth > 960 ? 360 : 20)),
    );
    const next = Math.max(320, Math.min(max, requested));
    setRailWidth(next);
    try {
      localStorage.setItem("twin-rail-width", String(next));
    } catch {}
  };
  useEffect(() => {
    rail.current?.parentElement?.style.setProperty(
      "--rail-width",
      railWidth + "px",
    );
  }, [railWidth]);
  useEffect(() => {
    const resize = () => resizeRail(railWidth);
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [railWidth]);
  const { project, workspace, tab, setTab, busy, act, openFile } = props;
  const [error, setError] = useState("");
  const sourceFiles = project.files.filter(
    (file) => !file.deleted && !file.archived && !file.superseded,
  );
  const brand = project.bindings.find((binding) => binding.type === "brands");
  const bindings = project.bindings.filter(
    (binding) => binding.type !== "brands",
  );
  const overview = tab === "资料";
  const run = (action: Parameters<Dispatch>[0]) =>
    void act(action).catch(() => {});
  const upload = (role: Role) => (
    <UploadGroup
      key={role}
      role={role}
      project={project}
      busy={busy}
      act={act}
      openFile={openFile}
      onError={setError}
    />
  );

  return (
    <aside
      ref={rail}
      className={
        "inspector project-rail " + (overview ? "is-overview" : "is-detail")
      }
      aria-label="项目资料"
    >
      <ResizeHandle width={railWidth} onChange={resizeRail} />
      <header className="project-rail-header">
        {!overview && (
          <button
            className="project-rail-icon"
            aria-label="返回项目资料"
            onClick={() => setTab("资料")}
          >
            <ArrowLeft size={17} />
          </button>
        )}
        <h2>{overview ? "项目资料" : tab === "设置" ? "项目设置" : tab}</h2>
        <button
          className="project-rail-icon"
          aria-label="收起项目资料"
          onClick={props.onClose}
        >
          <X size={17} />
        </button>
      </header>
      {overview ? (
        <div className="project-rail-body">
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <section aria-label="制作资料">
            <h3>制作资料</h3>
            {upload("product")}
            {upload("requirements")}
            <details className="project-rail-optional">
              <summary>
                <Plus size={15} />
                补充资料
                <ChevronDown size={14} />
              </summary>
              {upload("training")}
              {upload("custom")}
            </details>
          </section>
          <section aria-label="本次参考">
            <h3>本次参考</h3>
            {upload("reference")}
          </section>
          <section aria-label="制作文件">
            <h3>制作文件</h3>
            <div className="project-rail-file-links">
              {(
                [
                  [
                    "方案",
                    "制作方案",
                    BookOpen,
                    project.plan
                      ? `${project.plan.slots.length} 个图位`
                      : "待分析",
                  ],
                  [
                    "图需",
                    "图需概览",
                    Table2,
                    project.plan
                      ? `${project.plan.slots.length} 个图位`
                      : "待整理",
                  ],
                  [
                    "图片",
                    "图片与检查",
                    Images,
                    `${project.run.jobs.filter((job) => job.fileId).length} 个版本`,
                  ],
                  ["文件", "项目文件", Files, `${sourceFiles.length} 个文件`],
                ] as const
              ).map(([value, title, Icon, detail]) => (
                <button key={value} onClick={() => setTab(value)}>
                  <Icon size={17} />
                  <span>{title}</span>
                  <small>{detail}</small>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          </section>
          <section aria-label="品牌规范">
            <h3>品牌规范</h3>
            <RailRow
              icon={<Palette size={19} />}
              title={brand?.name || "关联品牌规范"}
              detail={
                brand
                  ? `已引用 v${brand.version} · 查看品牌要求`
                  : "整理品牌资料与视觉规范"
              }
              onClick={props.onBrand}
            />
          </section>
          {!!bindings.length && (
            <details className="project-rail-optional">
              <summary>
                本次引用<small>{bindings.length}</small>
                <ChevronDown size={14} />
              </summary>
              {bindings.map((binding) => (
                <p key={binding.id}>
                  {binding.name} · v{binding.version}
                </p>
              ))}
            </details>
          )}
          <nav className="project-rail-links" aria-label="项目管理">
            <button onClick={() => setTab("设置")}>
              <Settings2 size={18} />
              项目设置
            </button>
            <button onClick={props.onMaterials}>
              <Images size={18} />
              全部项目素材
            </button>
          </nav>
        </div>
      ) : tab === "设置" ? (
        <div className="project-rail-body project-rail-settings">
          <ProjectPreferences
            project={project}
            openProject={() => setTab("文件")}
          />
          <button
            className="project-rail-settings-link"
            onClick={props.onModels}
          >
            <Settings2 size={16} />
            管理模型服务
          </button>
        </div>
      ) : null}
      <div className="project-rail-detail" hidden={overview || tab === "设置"}>
        <Inspector
          models={workspace?.settings.models}
          tab={tab}
          project={project}
          file={props.file}
          setFile={props.setFile}
          jobId={props.jobId}
          setJobId={props.setJobId}
          slotId={props.slotId}
          setSlotId={props.setSlotId}
          openFile={openFile}
          act={act}
          busy={busy}
        />
      </div>
      <footer className="project-tools">
        <button
          disabled={busy}
          onClick={() => run("project.open")}
          title="打开项目文件夹"
          aria-label="打开项目文件夹"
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
  );
}
