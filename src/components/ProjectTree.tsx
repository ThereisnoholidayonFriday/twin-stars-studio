import { useState } from "react";
import type { Project } from "../types";
import { normalizeProject } from "../projectCanvases";
import {
  activeConversationId,
  rootConversationId,
} from "../projectConversations";
import "./ProjectTree.css";
import { LifecycleActions } from './LifecycleControls';
import type { LifecycleAction } from '../lifecycle';

export default function ProjectTree({
  project,
  active,
  mode,
  onOpen,
  onAdd,
  onAddConversation,
  onRenameConversation,
  onRename,
  onRemove,
  onRenameProject,
  onProjectAction,
}: {
  project: Project;
  active: boolean;
  mode: string;
  onOpen: (mode: "workbench" | "canvas", canvasId?: string) => void;
  onAdd: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onAddConversation: () => void;
  onRenameConversation: (id: string, name: string) => void;
  onRenameProject: () => void;
  onProjectAction: (action: LifecycleAction) => void;
}) {
  const p = normalizeProject(project);
  const [expanded, setExpanded] = useState(active);
  const [editing, setEditing] = useState("");
  return (
    <div className="project-tree">
      <div className="project-tree-heading"><button
        className="project-tree-title"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        onDoubleClick={onRenameProject}
      >
        {expanded ? "▾" : "▸"} {p.name}
      </button>
      <LifecycleActions item={project} name={`项目 ${p.name}`} floating onRename={onRenameProject} onAction={onProjectAction}/>
      </div>
      {expanded && (
        <div className="project-tree-children">
          {p.kind !== "canvas" && (
            <button
              className={`project-tree-entry ${active && mode === "workbench" && activeConversationId(p) === rootConversationId(p) ? "selected" : ""}`}
              onClick={() => onOpen("workbench", rootConversationId(p))}
            >
              <span>{p.name}</span>
              <small>Chat</small>
            </button>
          )}
          {p.conversations
            ?.filter((c) => !c.archivedAt)
            .map((chat) => (
              <div key={chat.id} className="project-tree-child">
                {editing === chat.id ? (
                  <input
                    autoFocus
                    aria-label="子对话名称"
                    defaultValue={chat.name}
                    onBlur={(e) => {
                      if (e.target.value.trim())
                        onRenameConversation(chat.id, e.target.value.trim());
                      setEditing("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setEditing("");
                    }}
                  />
                ) : (
                  <button
                    className={`project-tree-entry ${active && mode === "workbench" && activeConversationId(p) === chat.id ? "selected" : ""}`}
                    onClick={() => onOpen("workbench", chat.id)}
                    onDoubleClick={() => setEditing(chat.id)}
                  >
                    <span>{chat.name}</span>
                    <small>Chat</small>
                  </button>
                )}
                <button
                  title={`重命名对话 ${chat.name}`}
                  onClick={() => setEditing(chat.id)}
                >
                  ✎
                </button>
              </div>
            ))}
          {p.canvases!.map((canvas, index) => (
            <div key={canvas.id} className={index ? "project-tree-child" : ""}>
              {editing === canvas.id ? (
                <input
                  autoFocus
                  aria-label="画布名称"
                  defaultValue={canvas.name}
                  onBlur={(e) => {
                    if (e.target.value.trim())
                      onRename(canvas.id, e.target.value.trim());
                    setEditing("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing("");
                  }}
                />
              ) : (
                <button
                  className={`project-tree-entry ${active && mode === "canvas" && p.activeCanvasId === canvas.id ? "selected" : ""}`}
                  onDoubleClick={() => index && setEditing(canvas.id)}
                  onClick={() => onOpen("canvas", canvas.id)}
                >
                  <span>{index ? canvas.name : p.name}</span>
                  <small>Canvas</small>
                </button>
              )}
              {!!index && (
                <>
                  <button
                    title="重命名画布"
                    onClick={() => setEditing(canvas.id)}
                  >
                    ✎
                  </button>
                  <button
                    title={`删除画布 ${canvas.name}`}
                    onClick={() => onRemove(canvas.id)}
                  >
                    ×
                  </button>
                </>
              )}
            </div>
          ))}
          <button className="project-tree-add" onClick={onAdd}>
            ＋ 创建子画布
          </button>
          <button className="project-tree-add" onClick={onAddConversation}>
            ＋ 新建子对话
          </button>
        </div>
      )}
    </div>
  );
}
