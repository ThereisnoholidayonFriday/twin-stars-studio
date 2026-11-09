import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BookOpen, Plus, Trash2, X } from "lucide-react";
import type { Project } from "../types";
import {
  activeMemoryEntries,
  historyDigest,
  projectConversation,
  searchProjectConversation,
  exportProjectConversation,
  MEMORY_LIMIT,
  MEMORY_TEXT_LIMIT,
  projectMemory,
  type MemoryEntry,
} from "../projectMemory";
import "./ProjectMemoryDialog.css";
import { readingNotes, removeReadingNotes, sourceKey } from "../readingMemory";
import { projectFolders, validResourceSources } from "../projectResources";
import { ResourceSources } from "./ProjectResources";
import BrandMemory from "./BrandMemory";

export default function ProjectMemoryDialog({
  project,
  onChange,
  onClose,
  embedded = false,
}: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onClose: () => void;
  embedded?: boolean;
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
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const conversation = useMemo(
    () => projectConversation(project, true),
    [project],
  );
  const matches = useMemo(
    () => searchProjectConversation(project, query),
    [project, query],
  );
  const pageCount = Math.max(1, Math.ceil(matches.length / 30));
  const currentPage = Math.min(page, pageCount - 1);
  function exportHistory() {
    const url = URL.createObjectURL(
      new Blob([exportProjectConversation(project)], {
        type: "text/markdown;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.name.replace(/[<>:"/\\|?*]/g, "_")}-完整项目对话.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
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
  const digest = useMemo(() => historyDigest(project), [project]);
  useEffect(() => {
    if (!embedded) dialog.current?.showModal();
  }, [embedded]);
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
  const content = (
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
              <strong>自动引用项目对话记忆</strong>
              <small>
                全部对话自动保存在本机，无需逐条操作。关闭仅暂停模型引用，不删除记录。
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
          </label>
          <section className="project-memory-history">
            <h3>
              完整对话记忆{" "}
              <small>
                {conversation.length} 条 ·{" "}
                {new Set(conversation.map((m) => m.sessionId)).size} 个对话
              </small>
            </h3>
            <p>
              覆盖主对话、子对话和所有画布，保留双方完整原文。短对话完整引用；超出模型长度时，从全部历史检索相关片段和近期记录。未完成回复仅保留记录，不作为已完成结论；删除或修改后，引用内容同步更新。
            </p>
            <div className="project-memory-history-tools">
              <input
                aria-label="搜索全部项目对话"
                placeholder="搜索全部对话内容、对话名称…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
              <button
                type="button"
                className="button secondary"
                onClick={exportHistory}
              >
                导出完整对话
              </button>
            </div>
            <p>
              {query
                ? `搜索到 ${matches.length} 条记录`
                : "以下显示原始对话，未做摘要替换。"}
            </p>
            <div className="project-memory-history-list">
              {matches
                .slice(currentPage * 30, (currentPage + 1) * 30)
                .map((m) => (
                  <article key={m.key}>
                    <small>
                      {m.session} · {m.channel === "canvas" ? "Canvas" : "Chat"}{" "}
                      ·{" "}
                      {m.role === "user"
                        ? "你"
                        : m.role === "system"
                          ? "系统"
                          : m.role === "assistant"
                            ? "助手"
                            : m.role}{" "}
                      · {m.time}
                      {m.incomplete ? " · 未完成" : ""}
                    </small>
                    <pre>{m.text}</pre>
                    {!!m.assetIds.length && (
                      <small>
                        图片引用：
                        {m.assetIds
                          .map(
                            (id) =>
                              project.assets.find((a) => a.id === id)?.name ||
                              id,
                          )
                          .join("、")}
                      </small>
                    )}
                  </article>
                ))}
              {!matches.length && <p>暂无匹配的对话记录。</p>}
            </div>
            {pageCount > 1 && (
              <div className="project-memory-pagination">
                <button
                  type="button"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  上一页
                </button>
                <span>
                  {currentPage + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage + 1 >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </section>
          <section>
            <h3>
              补充固定要求（可选）{" "}
              <small>
                {entries.length}/{MEMORY_LIMIT}
              </small>
            </h3>
            <p>
              适合长期保留的产品事实、设计规范和禁止事项。本次明确要求优先。
            </p>
            {!entries.length && (
              <div className="project-memory-empty">
                对话已自动记录。只有需要特别强调的长期要求，才需要在这里补充。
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
              添加固定要求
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
          <small>全部对话随项目自动保存，下面仅保存设置</small>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            保存设置
          </button>
        </footer>
      </form>
  );
  return embedded ? <section className="project-memory-dialog project-memory-embedded" aria-labelledby={titleId}>{content}</section> : <dialog ref={dialog} className="project-memory-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}>{content}</dialog>;
}
