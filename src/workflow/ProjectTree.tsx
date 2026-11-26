import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Folder,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type { Dispatch } from "./Workspace";
import type { ProjectRow, SessionRow } from "./types";
import "./project-tree.css";

export const itemState = (item: { deleted?: boolean; archived?: boolean }) =>
  item.deleted ? "deleted" : item.archived ? "archived" : "active";
const pinnedFirst = (a: { pinnedAt?: string }, b: { pinnedAt?: string }) =>
  (b.pinnedAt || "").localeCompare(a.pinnedAt || "");

export function TreeActions({
  item,
  projectId,
  kind,
  act,
  disabled,
  onAdd,
}: {
  item: SessionRow | ProjectRow;
  projectId: string;
  kind: "project" | "session";
  act: Dispatch;
  disabled: boolean;
  onAdd?: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [rename, setRename] = useState(false);
  const [name, setName] = useState(item.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const title = `${kind === "project" ? "项目" : "对话"} ${item.name}`;
  const status = itemState(item);
  const close = () => {
    setPosition(undefined);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!position) return;
    menu.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
    const outside = (event: PointerEvent) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        setPosition(undefined);
    };
    const dismiss = () => setPosition(undefined);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
    };
  }, [position]);
  useEffect(() => {
    if (rename) {
      dialog.current?.showModal();
      dialog.current?.querySelector("input")?.select();
    }
  }, [rename]);
  const execute = async (
    action: "rename" | "pin" | "status",
    data: Record<string, unknown>,
  ) => {
    setSaving(true);
    setError("");
    try {
      await act(`${kind}.${action}`, {
        projectId,
        ...(kind === "session" ? { sessionId: item.id } : {}),
        ...data,
      });
      setRename(false);
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <button
        ref={trigger}
        className="tree-more"
        aria-label={"管理" + title}
        title={"管理" + title}
        aria-haspopup="menu"
        aria-expanded={!!position}
        onClick={() => {
          if (position) {
            close();
            return;
          }
          const rect = trigger.current!.getBoundingClientRect();
          setPosition({
            left: Math.max(
              8,
              Math.min(rect.right - 206, window.innerWidth - 214),
            ),
            top: Math.max(
              8,
              Math.min(rect.bottom + 4, window.innerHeight - 265),
            ),
          });
        }}
      >
        <MoreHorizontal size={17} />
      </button>
      {position &&
        createPortal(
          <div
            ref={menu}
            className="tree-action-menu"
            role="menu"
            aria-label={"管理" + title}
            style={position}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
              if (event.key === "Tab") {
                setPosition(undefined);
                return;
              }
              const buttons = Array.from(
                menu.current!.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ),
              );
              const index = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                buttons[
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? buttons.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          buttons.length) %
                        buttons.length
                ]?.focus();
              }
            }}
          >
            <button
              role="menuitem"
              disabled={disabled || saving}
              onClick={() => {
                close();
                setName(item.name);
                setError("");
                setRename(true);
              }}
            >
              <Pencil size={14} />
              重命名
            </button>
            <button
              role="menuitem"
              disabled={disabled || saving}
              onClick={() => void execute("pin", { pinned: !item.pinnedAt })}
            >
              {item.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
              {item.pinnedAt ? "取消置顶" : "置顶"}
            </button>
            {status === "active" ? (
              <button
                role="menuitem"
                disabled={disabled || saving}
                onClick={() => void execute("status", { status: "archived" })}
              >
                <Archive size={14} />
                归档
              </button>
            ) : (
              <button
                role="menuitem"
                disabled={disabled || saving}
                onClick={() => void execute("status", { status: "active" })}
              >
                <RotateCcw size={14} />
                恢复到使用中
              </button>
            )}
            {status !== "deleted" && (
              <button
                role="menuitem"
                disabled={disabled || saving}
                onClick={() => void execute("status", { status: "deleted" })}
              >
                <Trash2 size={14} />
                移到回收站
              </button>
            )}
            {onAdd && status === "active" && (
              <button
                role="menuitem"
                disabled={disabled || saving}
                onClick={() => {
                  close();
                  onAdd();
                }}
              >
                <MessageSquarePlus size={14} />
                新建对话
              </button>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>,
          document.body,
        )}
      {rename &&
        createPortal(
          <dialog
            ref={dialog}
            className="tree-rename-dialog"
            aria-label={"重命名" + title}
            onCancel={() => setRename(false)}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!saving && name.trim())
                  void execute("rename", { name: name.trim() });
              }}
            >
              <header>
                <h2>重命名{kind === "project" ? "项目" : "对话"}</h2>
                <button
                  type="button"
                  aria-label="关闭重命名"
                  disabled={saving}
                  onClick={() => setRename(false)}
                >
                  <X size={17} />
                </button>
              </header>
              <label>
                {kind === "project" ? "项目名称" : "对话名称"}
                <input
                  autoFocus
                  value={name}
                  maxLength={120}
                  disabled={saving}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <footer>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setRename(false)}
                >
                  取消
                </button>
                <button className="primary" disabled={saving || !name.trim()}>
                  保存
                </button>
              </footer>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}

export function ProjectTree({
  projects,
  current,
  activeSessionId,
  active,
  filter,
  busy,
  act,
  openProject,
  openSession,
  openArchives,
}: {
  projects: ProjectRow[];
  current: string;
  activeSessionId?: string;
  active: boolean;
  filter: string;
  busy: boolean;
  act: Dispatch;
  openProject: (id: string) => void;
  openSession: (projectId: string, sessionId: string) => Promise<void>;
  openArchives: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (current) setExpanded((values) => new Set([...values, current]));
  }, [current]);
  const contextMenu = (event: React.MouseEvent | React.KeyboardEvent) => {
    if (
      event.type === "keydown" &&
      !["ContextMenu", "F10"].includes((event as React.KeyboardEvent).key)
    )
      return;
    if (
      event.type === "keydown" &&
      (event as React.KeyboardEvent).key === "F10" &&
      !(event as React.KeyboardEvent).shiftKey
    )
      return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLButtonElement>(".tree-more")?.click();
  };
  return (
    <div className="project-list project-tree-list">
      {projects
        .filter(
          (p) =>
            itemState(p) === "active" &&
            (p.name.includes(filter) ||
              p.sessions?.some((s) => s.name.includes(filter))),
        )
        .sort(pinnedFirst)
        .map((project) => {
          const sessions = [...(project.sessions || [])].sort(pinnedFirst);

          const add = async () => {
            try {
              await act("session.create", {
                projectId: project.id,
                name: (project.kind === "canvas" ? "灵感画布 " : "制作对话 ") + (sessions.length + 1),
              });
              openProject(project.id);
            } catch {}
          };
          const renderSession = (session: SessionRow) => (
            <div
              key={session.id}
              className={
                "project-tree-child " +
                (current === project.id &&
                active &&
                activeSessionId === session.id
                  ? "selected"
                  : "")
              }
              onContextMenu={contextMenu}
              onKeyDown={contextMenu}
            >
              <button
                className="project-tree-session"
                disabled={itemState(session) !== "active"}
                title={session.name}
                onClick={() => void openSession(project.id, session.id)}
              >
                {!!session.pinnedAt && <Pin size={11} aria-label="已置顶" />}
                  <span>{session.name}</span>
              </button>
              <TreeActions
                item={session}
                projectId={project.id}
                kind="session"
                act={act}
                disabled={busy}
              />
            </div>
          );
          return (
            <section
              className="project-tree"
              key={project.id}
              aria-label={"项目 " + project.name}
            >
              <div
                className="project-tree-heading"
                onContextMenu={contextMenu}
                onKeyDown={contextMenu}
              >
                <button
                  className="tree-expand"
                  aria-label={
                    (expanded.has(project.id) ? "收起项目 " : "展开项目 ") +
                    project.name
                  }
                  aria-expanded={expanded.has(project.id)}
                  onClick={() =>
                    setExpanded((values) => {
                      const next = new Set(values);
                      if (next.has(project.id)) next.delete(project.id);
                      else next.add(project.id);
                      return next;
                    })
                  }
                >
                  {expanded.has(project.id) ? (
                    <ChevronDown size={12} />
                  ) : (
                    <ChevronRight size={12} />
                  )}
                </button>
                <button
                  className="project-tree-title"
                  title={project.name}
                  aria-label={"打开项目 " + project.name}
                  onClick={() => {
                    openProject(project.id);
                    setExpanded((values) => new Set([...values, project.id]));
                  }}
                >
                  {expanded.has(project.id) ? (
                    <FolderOpen size={17} />
                  ) : (
                    <Folder size={17} />
                  )}
                  {!!project.pinnedAt && <Pin size={11} aria-label="已置顶" />}
                  <span className="project-tree-name">{project.name}</span>
                  <span className="project-kind-label">{project.kind === "canvas" ? "灵感画布" : project.projectMode === "chat" ? "历史对话" : "视觉制作"}</span>
                </button>
                <TreeActions
                  item={project}
                  projectId={project.id}
                  kind="project"
                  act={act}
                  disabled={busy}
                  onAdd={() => void add()}
                />
              </div>
              {expanded.has(project.id) && (
                <div className="project-tree-children">
                  {sessions
                    .filter((s) => itemState(s) === "active")
                    .map(renderSession)}
                  <button
                    className="tree-add"
                    disabled={busy}
                    onClick={() => void add()}
                  >
                    <MessageSquarePlus size={14} />
                    {project.kind === "canvas" ? "新建画布" : "新建制作对话"}
                  </button>
                </div>
              )}
            </section>
          );
        })}
      <button className="tree-archive-link" onClick={openArchives}>
        <Archive size={14} />
        全部项目与归档
      </button>
    </div>
  );
}
