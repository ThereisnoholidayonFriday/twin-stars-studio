import { useState, type MouseEvent, type KeyboardEvent } from "react";
import { Pin, MessageSquare, Scan, Plus, ChevronDown, ChevronRight } from "lucide-react";
import { browserRedesignEnabled } from '../browserAppearance';
import type { Project } from "../types";
import { activeConversationId, rootConversationId } from "../projectConversations";
import { projectTreeItems, type ProjectItemKind, type ProjectTreeItem } from "../projectItems";
import { isActiveItem, itemStatus, type LifecycleAction } from "../lifecycle";
import { LifecycleActions } from "./LifecycleControls";
import "./ProjectTree.css";
function openRowMenu(event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) {
  if(event.type==='keydown' && !((event as KeyboardEvent).key==='ContextMenu'||(event as KeyboardEvent).key==='F10'&&(event as KeyboardEvent).shiftKey))return;
  if((event.target as HTMLElement).closest('input'))return;
  event.preventDefault();event.stopPropagation();
  const menu=event.currentTarget.querySelector<HTMLDetailsElement>(':scope > .lifecycle-menu');
  if(menu){menu.open=true;menu.querySelector<HTMLElement>('summary')?.focus();}
}

export default function ProjectTree({
  project, active, mode, onOpen, onAdd, onAddConversation,
  onRenameItem, onItemAction, onToggleItemPin,
  onRenameProject, onProjectAction, onTogglePin,
}: {
  project: Project;
  active: boolean;
  mode: string;
  onOpen: (mode: ProjectItemKind, id?: string) => void;
  onAdd: () => void;
  onAddConversation: () => void;
  onRenameItem: (kind: ProjectItemKind, id: string, name: string) => void;
  onItemAction: (kind: ProjectItemKind, id: string, action: LifecycleAction) => void;
  onToggleItemPin: (kind: ProjectItemKind, id: string) => void;
  onRenameProject: () => void;
  onProjectAction: (action: LifecycleAction) => void;
  onTogglePin: () => void;
}) {
  const [expanded, setExpanded] = useState(active);
  const [editing, setEditing] = useState("");
  const items = projectTreeItems(project);
  const retained = items.filter(item => !isActiveItem(item));
  const renderItem = (item: ProjectTreeItem) => {
    const status = itemStatus(item);
    const selected = active && mode === item.kind && (item.kind === 'canvas' ? project.activeCanvasId === item.id : activeConversationId(project) === item.id);
    return <div key={item.id} className="project-tree-child" onContextMenu={openRowMenu} onKeyDown={openRowMenu}>
      {editing === item.id ? <input
        autoFocus
        aria-label={item.kind === 'canvas' ? '画布名称' : '子对话名称'}
        defaultValue={item.name}
        maxLength={120}
        onBlur={e => { if (e.target.value.trim()) onRenameItem(item.kind, item.id, e.target.value.trim()); setEditing(''); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(''); }}
      /> : <button
        className={`project-tree-entry ${selected ? 'selected' : ''}`}
        disabled={status !== 'active'}
        title={item.name}
        onClick={() => onOpen(item.kind, item.id)}
        onDoubleClick={() => setEditing(item.id)}
      >
        {item.pinnedAt && <Pin size={11} aria-label="已置顶" className="project-tree-pin" />}
        {browserRedesignEnabled && (item.kind === 'canvas' ? <Scan size={17}/> : <MessageSquare size={17}/>)}
        <span>{browserRedesignEnabled && item.id === rootConversationId(project) && !project.rootConversationState?.name ? '主对话' : browserRedesignEnabled && item.kind === 'canvas' && item.name === '默认画布' ? '主画布' : item.name}</span>
        <small data-kind={item.kind === 'canvas' ? 'canvas' : 'chat'}>{item.kind === 'canvas' ? 'Canvas' : 'Chat'}</small>
      </button>}
      <LifecycleActions item={item} name={`${item.kind === 'canvas' ? '画布' : '对话'} ${item.name}`} floating
        onRename={() => setEditing(item.id)}
        onTogglePin={() => onToggleItemPin(item.kind, item.id)}
        onAction={action => onItemAction(item.kind, item.id, action)} />
    </div>;
  };
  return <div className="project-tree">
    <div className="project-tree-heading" onContextMenu={openRowMenu} onKeyDown={openRowMenu}>
      <button className="project-tree-title" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} onDoubleClick={onRenameProject}>
        {browserRedesignEnabled ? expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/> : expanded ? '▾' : '▸'} {project.pinnedAt && <Pin size={11} aria-label="已置顶" />} {project.name}
      </button>
      <LifecycleActions item={project} name={`项目 ${project.name}`} floating onRename={onRenameProject} onAction={onProjectAction} onTogglePin={onTogglePin}
        onAddCanvas={() => { setExpanded(true); onAdd(); }}
        onAddConversation={() => { setExpanded(true); onAddConversation(); }} />
    </div>
    {expanded && <div className="project-tree-children">
      {items.filter(isActiveItem).map(renderItem)}
      {browserRedesignEnabled && <details className="browser-tree-add" data-transient-menu>
        <summary><Plus size={17}/>添加对话或画布</summary>
        <div><button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onAddConversation(); }}><MessageSquare size={16}/>新建子对话</button><button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onAdd(); }}><Scan size={16}/>新建子画布</button></div>
      </details>}
      {!!retained.length && <details className="project-tree-retained">
        <summary>子项目归档与回收站 · {retained.length}</summary>
        {(['archived', 'deleted'] as const).map(status => {
          const entries = retained.filter(item => itemStatus(item) === status);
          return entries.length ? <section key={status}>
            <small className="project-tree-status">{status === 'archived' ? '已归档' : '回收站'}</small>
            {entries.map(renderItem)}
          </section> : null;
        })}
      </details>}
    </div>}
  </div>;
}
