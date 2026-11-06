import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Trash2, X } from "lucide-react";
import type { Project } from "../types";
import {
  activeMemoryEntries,
  historyDigest,
  MEMORY_LIMIT,
  MEMORY_TEXT_LIMIT,
  projectMemory,
  type MemoryEntry,
} from "../projectMemory";
import "./ProjectMemoryDialog.css";
import { readingNotes, removeReadingNotes, sourceKey } from "../readingMemory";
import { projectFolders, validResourceSources } from "../projectResources";
import { ResourceSources } from "./ProjectResources";
import BrandMemory from './BrandMemory';

export default function ProjectMemoryDialog({
  project,
  onChange,
  onClose,
}: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const memory = projectMemory(project);
  const [entries, setEntries] = useState<MemoryEntry[]>(() =>
    memory.entries.map((e) => ({ ...e })),
  );
  const [enabled, setEnabled] = useState(memory.enabled);
  const [clearReadings, setClearReadings] = useState(false);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [validNotes, setValidNotes] = useState<Set<string>>();
  const readings = useMemo(
    () => [
      ...new Map(
        Object.values(project.folderMemories || {})
          .flatMap(readingNotes)
          .map((n) => [n.id, n]),
      ).values(),
    ],
    [project.folderMemories],
  );
  useEffect(() => {
    let active = true;
    void validResourceSources(
      projectFolders(project),
      [
        ...new Map(
          readings.flatMap((n) => n.sources).map((s) => [sourceKey(s), s]),
        ).values(),
      ],
      project.id,
    ).then((sources) => {
      const keys = new Set(sources.map(sourceKey));
      if (active)
        setValidNotes(
          new Set(
            readings
              .filter((n) => n.sources.every((s) => keys.has(sourceKey(s))))
              .map((n) => n.id),
          ),
        );
    });
    return () => {
      active = false;
    };
  }, [readings, project.id, project.linkedFolders, project.linkedFolder]);
  const active = useMemo(
    () => new Set(activeMemoryEntries(project).map((e) => e.id)),
    [project],
  );
  const digest = useMemo(
    () => historyDigest(project),
    [project.messages, project.canvasChat],
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function save() {
    if (entries.some((e) => !e.text.trim())) {
      setError("请填写记忆内容，或移除空白条目。");
      return;
    }
    onChange({
      memory: {
        version: 1,
        enabled,
        entries: entries.map((e) => ({ ...e, text: e.text.trim() })),
      },
      ...(clearReadings ||
      enabled !== memory.enabled ||
      JSON.stringify(entries) !== JSON.stringify(memory.entries)
        ? { folderMemories: undefined }
        : removed.size
          ? {
              folderMemories: removeReadingNotes(
                project.folderMemories,
                removed,
              ),
            }
          : {}),
    });
    onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="project-memory-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <header>
          <div>
            <h2 id={titleId}>
              <BookOpen size={20} />
              项目记忆
            </h2>
            <p>{project.name} · 仅用于当前项目</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭项目记忆"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        <div className="project-memory-body">
          <label className="project-memory-toggle">
            <span>
              <strong>使用项目上下文</strong>
              <small>工作台、画布、生图和 Agent 资料读取共享要求与相关历史。</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
          </label>
          <section>
            <h3>
              固定要求{" "}
              <small>
                {entries.length}/{MEMORY_LIMIT}
              </small>
            </h3>
            <p>
              适合长期保留的产品事实、设计规范和禁止事项。本次明确要求优先。
            </p>
            {!entries.length && (
              <div className="project-memory-empty">
                还没有固定要求。可手动添加，也可在消息上点击“记住这条”。
              </div>
            )}
            {entries.map((entry, index) => (
              <article className="project-memory-entry" key={entry.id}>
                <label htmlFor={`${titleId}-${entry.id}`}>
                  记忆 {index + 1}
                </label>
                <textarea
                  id={`${titleId}-${entry.id}`}
                  value={entry.text}
                  maxLength={MEMORY_TEXT_LIMIT}
                  rows={3}
                  onChange={(e) => {
                    const text = e.target.value;
                    setEntries((all) =>
                      all.map((item) =>
                        item.id === entry.id
                          ? {
                              ...item,
                              text,
                              source: undefined,
                              updatedAt: new Date().toISOString(),
                            }
                          : item,
                      ),
                    );
                  }}
                />
                <footer>
                  <small>
                    {entry.source
                      ? active.has(entry.id)
                        ? "来源：项目对话 · 来源删除后自动停用"
                        : "已停用：来源消息已删除或修改"
                      : "手动保存"}{" "}
                    · {entry.text.length}/{MEMORY_TEXT_LIMIT}
                  </small>
                  <button
                    type="button"
                    aria-label={`移除记忆 ${index + 1}`}
                    onClick={() =>
                      setEntries((all) =>
                        all.filter((item) => item.id !== entry.id),
                      )
                    }
                  >
                    <Trash2 size={14} />
                    移除固定
                  </button>
                </footer>
              </article>
            ))}
            <button
              type="button"
              className="button secondary"
              disabled={entries.length >= MEMORY_LIMIT}
              onClick={() =>
                setEntries((all) => [
                  ...all,
                  {
                    id: crypto.randomUUID(),
                    text: "",
                    updatedAt: new Date().toISOString(),
                  },
                ])
              }
            >
              <Plus size={14} />
              添加记忆
            </button>
            <p className="project-memory-hint">
              移除固定不会删除原对话。需要停止使用某条历史内容，请删除对应消息。
            </p>
          </section>
          <BrandMemory project={project} />
          <details>
            <summary>历史摘要 · 原文摘录</summary>
            <p>
              自动从较早用户消息整理，不额外调用模型。原始对话保留；删除消息后摘录同步失效。
            </p>
            <pre>{digest || "对话较短，暂不需要摘要。"}</pre>
          </details>
          <details>
            <summary>资料阅读记录</summary>
            <p>
              笔记逐条核对来源，仅供当前项目成员参考；不会自动变成固定要求。文件更新或解除关联后停用对应笔记。
            </p>
            {readings
              .filter((n) => !removed.has(n.id))
              .map((note) => (
                <article className="project-memory-entry" key={note.id}>
                  <p>{note.text}</p>
                  <small>
                    {!validNotes
                      ? "正在核对来源…"
                      : validNotes.has(note.id)
                        ? "来源有效 · 调用前再次校验"
                        : "已停用 · 来源已变更或无法访问"}
                  </small>
                  <ResourceSources project={project} sources={note.sources} />
                  <button
                    type="button"
                    onClick={() =>
                      setRemoved((ids) => new Set([...ids, note.id]))
                    }
                  >
                    <Trash2 size={14} /> 移除阅读笔记
                  </button>
                </article>
              ))}
            {!readings.length && (
              <p className="project-memory-empty">尚无带来源的阅读笔记。</p>
            )}
            <ul>
              {[
                ...new Set(
                  Object.values(project.folderMemories || {}).flatMap((m) =>
                    m.readingNotes === undefined
                      ? m.sources.filter((s) => !s.includes("undefined"))
                      : [],
                  ),
                ),
              ].map((source) => (
                <li key={source}>{source}</li>
              ))}
            </ul>
            <label className="project-memory-reset">
              <input
                type="checkbox"
                checked={clearReadings}
                onChange={(e) => setClearReadings(e.target.checked)}
              />
              保存时清除阅读笔记，下次按需重新读取
            </label>
          </details>
          {error && (
            <p role="alert" className="project-memory-error">
              {error}
            </p>
          )}
        </div>
        <footer className="project-memory-footer">
          <small>随项目保存在本机</small>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            保存
          </button>
        </footer>
      </form>
    </dialog>
  );
}
