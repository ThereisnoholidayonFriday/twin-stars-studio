import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { MessagesSquare, Copy, X } from "lucide-react";
import type { Project } from "../types";
import InlineDisplay from "./InlineDisplay";
import "./ProjectConversations.css";

export const ProjectConversationContext = createContext<Project | null>(null);
export default function ProjectConversations({
  project: supplied,
}: {
  project: Project;
}) {
  const canonical = useContext(ProjectConversationContext);
  const project = canonical?.id === supplied.id ? canonical : supplied;
  const [open, setOpen] = useState(false),
    [source, setSource] = useState("chat"),
    [notice, setNotice] = useState("");
  const canvas = project.canvases?.find((c) => c.id === source);
  const child = project.conversations?.find((c) => c.id === source);
  const entries =
    source === "chat" || child
      ? (child?.messages || project.messages)
          .filter((m) => !m.deletedAt)
          .map((m) => ({ ...m, content: m.text }))
      : (canvas?.canvasChat || []).filter((m) => !m.deletedAt);
  const images = [
    ...project.assets,
    ...(canvas?.nodes || []).flatMap((n) =>
      n.data.url ? [{ id: n.id, url: n.data.url }] : [],
    ),
  ];
  return (
    <>
      <button
        title="项目对话记录"
        aria-label="项目对话记录"
        onClick={() => setOpen(true)}
      >
        <MessagesSquare size={14} />
      </button>
      {open &&
        createPortal(
          <div
            className="project-conversations-backdrop"
            onClick={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
          >
            <section
              className="project-conversations"
              role="dialog"
              aria-modal="true"
              aria-label="项目对话记录"
              onClick={(e) => e.stopPropagation()}
            >
              <header>
                <strong>项目对话记录</strong>
                <button
                  autoFocus
                  title="关闭"
                  aria-label="关闭项目对话记录"
                  onClick={() => setOpen(false)}
                >
                  <X size={18} />
                </button>
              </header>
              <select
                aria-label="选择对话记录"
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setNotice("");
                }}
              >
                <option value="chat">{project.name} · Chat</option>
                {project.conversations?.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name} · Chat{c.archivedAt ? "（已归档）" : ""}
                  </option>
                ))}
                {project.canvases?.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name} · Canvas
                  </option>
                ))}
              </select>
              <div className="project-conversations-scroll">
                {entries.length ? (
                  entries.map((m) => (
                    <article key={m.id}>
                      <small>
                        {m.role === "user" ? "你" : "助手"} · {m.time}
                      </small>
                      <p>
                        {m.inlineParts ? (
                          <InlineDisplay
                            parts={m.inlineParts}
                            images={images}
                          />
                        ) : (
                          m.content
                        )}
                      </p>
                      <button
                        title="复制引用文字"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              `引用${source === "chat" ? project.name : child?.name || canvas?.name}的对话：\n${m.content}`,
                            );
                            setNotice("引用文字已复制，可粘贴到任意对话。");
                          } catch {
                            setNotice("未能访问剪贴板，请选择文字复制。");
                          }
                        }}
                      >
                        <Copy size={13} />
                        复制引用文字
                      </button>
                    </article>
                  ))
                ) : (
                  <p>这里还没有对话。</p>
                )}
              </div>
              <small role="status">{notice}</small>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
