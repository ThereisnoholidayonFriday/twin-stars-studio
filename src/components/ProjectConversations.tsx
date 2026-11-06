import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { MessagesSquare, Copy, X } from "lucide-react";
import type { Project } from "../types";
import { itemStatus } from '../lifecycle';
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
  const sources = [
    ...(!project.rootConversationState?.purgedAt ? [{ ...project.rootConversationState, id: 'chat', name: project.rootConversationState?.name || project.name, kind: 'Chat' }] : []),
    ...(project.conversations || []).filter(c => !c.purgedAt).map(c => ({ ...c, kind: 'Chat' })),
    ...(project.canvases || []).filter(c => !c.purgedAt).map(c => ({ ...c, kind: 'Canvas' })),
  ];
  const selectedSource = sources.find(c => c.id === source) || sources[0];
  const sourceId = selectedSource?.id;
  const canvas = project.canvases?.find((c) => c.id === sourceId);
  const child = project.conversations?.find((c) => c.id === sourceId);
  const entries =
    sourceId === "chat" || child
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
                value={sourceId || ''}
                disabled={!sources.length}
                onChange={(e) => {
                  setSource(e.target.value);
                  setNotice("");
                }}
              >
                {!sources.length && <option value="">暂无对话记录</option>}
                {sources.map(c => <option value={c.id} key={c.id}>
                  {c.name} · {c.kind}{itemStatus(c) === 'deleted' ? '（回收站）' : itemStatus(c) === 'archived' ? '（已归档）' : ''}
                </option>)}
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
                              `引用${selectedSource?.name || project.name}的对话：\n${m.content}`,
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
