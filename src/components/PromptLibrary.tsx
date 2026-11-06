import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Download,
  Plus,
  Search,
  Star,
  Upload,
  X,
} from "lucide-react";
import type { StudioState } from "../types";
import {
  createPromptEntry,
  exportPromptEntries,
  importPromptEntries,
  libraryEntries,
  savePromptEntry,
  safePromptUrl,
  usePromptOnCanvas,
  type PromptEntry,
} from "../promptLibrary";
import { downloadFile, importImage, now } from "../utils";
import "./PromptLibrary.css";

export function PromptEditor({
  entry,
  categories,
  onSave,
  onClose,
}: {
  entry: PromptEntry;
  categories: string[];
  onSave: (entry: PromptEntry) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(entry),
    [tags, setTags] = useState(entry.tags.join("，")),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const patch = (value: Partial<PromptEntry>) =>
    setDraft((old) => ({ ...old, ...value }));
  return (
    <dialog
      className="prompt-editor"
      ref={dialog}
      onCancel={onClose}
      aria-label="编辑提示词"
    >
      <header>
        <div>
          <small>保存灵感，继续使用</small>
          <h2>{entry.title ? "编辑提示词" : "收录提示词"}</h2>
        </div>
        <button onClick={onClose} aria-label="关闭提示词编辑">
          <X size={19} />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            if (!draft.title.trim() || !draft.prompt.trim())
              throw new Error("请填写标题和提示词正文。");
            if (draft.sourceUrl && !safePromptUrl(draft.sourceUrl))
              throw new Error("来源链接需要是有效的 http 或 https 地址。");
            onSave({
              ...draft,
              tags: [
                ...new Set(
                  tags
                    .split(/[,，]/)
                    .map((t) => t.trim())
                    .filter(Boolean),
                ),
              ],
              sourceUrl: safePromptUrl(draft.sourceUrl),
            });
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <div className="prompt-editor-grid">
          <label>
            标题
            <input
              autoFocus
              required
              maxLength={200}
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            类型
            <select
              value={draft.kind}
              onChange={(e) =>
                patch({ kind: e.target.value as PromptEntry["kind"] })
              }
            >
              <option value="prompt">提示词收藏 · 保存好结果</option>
              <option value="template">反推模板 · 指导图片分析</option>
            </select>
          </label>
        </div>
        <label>
          {draft.kind === "template" ? "反推模板正文" : "提示词正文"}
          <textarea
            required
            maxLength={100000}
            rows={8}
            value={draft.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            placeholder="记录值得复用的提示词，或用于分析图片的反推模板…"
          />
        </label>
        <label>
          负向提示词（可选）
          <textarea
            rows={2}
            maxLength={10000}
            value={draft.negativePrompt}
            onChange={(e) => patch({ negativePrompt: e.target.value })}
          />
        </label>
        <div className="prompt-editor-grid">
          <label>
            分类
            <input
              list="prompt-category-options"
              maxLength={120}
              value={draft.category}
              onChange={(e) => patch({ category: e.target.value })}
            />
            <datalist id="prompt-category-options">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            标签（逗号分隔）
            <input
              maxLength={2000}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </label>
          <label>
            来源
            <input
              maxLength={120}
              value={draft.sourceTool}
              onChange={(e) => patch({ sourceTool: e.target.value })}
            />
          </label>
          <label>
            来源链接
            <input
              type="url"
              value={draft.sourceUrl}
              onChange={(e) => patch({ sourceUrl: e.target.value })}
              placeholder="https://…"
            />
          </label>
        </div>
        <label>
          备注
          <textarea
            rows={2}
            maxLength={10000}
            value={draft.notes}
            onChange={(e) => patch({ notes: e.target.value })}
          />
        </label>
        <div className="prompt-cover-editor">
          {draft.preview && <img src={draft.preview} alt="提示词参考图" />}
          <label className="button secondary">
            {loading ? "读取中…" : "添加 / 更换参考图"}
            <input
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={loading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setLoading(true);
                try {
                  const asset = await importImage(file);
                  if (asset.url.length > 14_000_000)
                    throw new Error("参考图过大，请使用小于 10 MB 的图片。");
                  patch({ preview: asset.url });
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setLoading(false);
                }
              }}
            />
          </label>
          {draft.preview && (
            <button type="button" onClick={() => patch({ preview: "" })}>
              移除参考图
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <label className="prompt-check">
            <input
              type="checkbox"
              checked={draft.favorite}
              onChange={(e) => patch({ favorite: e.target.checked })}
            />
            加入我的收藏
          </label>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" disabled={loading}>
            保存到提示词库
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export default function PromptLibrary({
  state,
  onUpdate,
  onNotify,
}: {
  state: StudioState;
  onUpdate: (change: (state: StudioState) => StudioState) => void;
  onNotify: (text: string) => void;
}) {
  const [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [source, setSource] = useState(""),
    [editing, setEditing] = useState<PromptEntry | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [target, setTarget] = useState(state.activeProjectId),
    [format, setFormat] = useState<"json" | "md" | "txt">("json"),
    [newCategory, setNewCategory] = useState(""),
    [importing, setImporting] = useState(false),
    [limit, setLimit] = useState(60);
  const entries = libraryEntries(state),
    active = entries.filter((e) => !e.deletedAt),
    categories = [
      ...new Set([
        ...(state.promptCategories || []),
        ...active.map((e) => e.category).filter(Boolean),
      ]),
    ].sort();
  const projects = state.projects.filter((p) => !p.deletedAt && !p.archivedAt),
    sources = [...new Set(active.map((e) => e.sourceTool).filter(Boolean))];
  const filtered = entries
    .filter(
      (e) =>
        (filter === "deleted" ? !!e.deletedAt : !e.deletedAt) &&
        (filter !== "favorites" || e.favorite) &&
        (filter !== "templates" || e.kind === "template") &&
        (filter !== "prompts" || e.kind === "prompt") &&
        (!category ||
          (category === "__none" ? !e.category : e.category === category)) &&
        (!source || e.sourceTool === source) &&
        [e.title, e.prompt, e.negativePrompt, e.notes, e.tags.join(" ")]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  useEffect(() => {
    setSelected([]);
    setLimit(60);
  }, [filter, query, category, source]);
  const patch = (entry: PromptEntry, values: Partial<PromptEntry>) =>
    onUpdate((s) => savePromptEntry(s, { ...entry, ...values }));
  const copy = async (entry: PromptEntry) => {
    try {
      const text =
        entry.prompt +
        (entry.negativePrompt
          ? "\n\n负向提示词：\n" + entry.negativePrompt
          : "");
      if (window.studioDesktop?.clipboard)
        await window.studioDesktop.clipboard.writeText(text);
      else await navigator.clipboard.writeText(text);
      onNotify("已复制完整提示词。");
    } catch {
      onNotify("复制失败，请打开条目后选择正文复制。");
    }
  };
  return (
    <section className="prompt-library" aria-label="提示词库">
      <header className="prompt-library-heading">
        <div>
          <span className="eyebrow">PROMPT COLLECTION</span>
          <h1>提示词库</h1>
          <p>收好反推模板，也留下每一次值得复用的结果。</p>
        </div>
        <div className="prompt-toolbar">
          <label className="button secondary">
            <Upload size={15} />
            {importing ? "导入中…" : "导入 JSON"}
            <input
              hidden
              disabled={importing}
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setImporting(true);
                try {
                  if (file.size > 25_000_000)
                    throw new Error("文件超过 25 MB，请分批导入。");
                  const text = await file.text();
                  importPromptEntries(text, []);
                  onUpdate((s) => ({
                    ...s,
                    promptLibrary: importPromptEntries(text, libraryEntries(s))
                      .entries,
                  }));
                  onNotify("导入完成，重复正文已跳过。");
                } catch (err) {
                  onNotify((err as Error).message);
                } finally {
                  setImporting(false);
                }
              }}
            />
          </label>
          <button
            className="button primary"
            onClick={() =>
              setEditing(
                createPromptEntry({
                  kind: filter === "templates" ? "template" : "prompt",
                  category: category === "__none" ? "" : category,
                }),
              )
            }
          >
            <Plus size={16} />
            手动录入
          </button>
        </div>
      </header>
      <div className="prompt-library-body">
        <aside aria-label="提示词分类">
          {[
            ["all", "全部内容", active.length],
            ["recent", "最近添加", active.length],
            ["favorites", "我的收藏", active.filter((e) => e.favorite).length],
            [
              "templates",
              "反推模板",
              active.filter((e) => e.kind === "template").length,
            ],
            [
              "prompts",
              "提示词成果",
              active.filter((e) => e.kind === "prompt").length,
            ],
            ["deleted", "最近删除", entries.filter((e) => e.deletedAt).length],
          ].map(([id, label, count]) => (
            <button
              key={id}
              className={filter === id ? "active" : ""}
              onClick={() => setFilter(String(id))}
            >
              {label}
              <span>{count}</span>
            </button>
          ))}
          <hr />
          <small>分类</small>
          <button
            className={!category ? "active" : ""}
            onClick={() => setCategory("")}
          >
            全部分类
          </button>
          <button
            className={category === "__none" ? "active" : ""}
            onClick={() => setCategory("__none")}
          >
            未分类
          </button>
          {categories.map((c) => (
            <button
              key={c}
              className={category === c ? "active" : ""}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const c = newCategory.trim();
              if (c) {
                onUpdate((s) => ({
                  ...s,
                  promptCategories: [
                    ...new Set([...(s.promptCategories || []), c]),
                  ],
                }));
                setCategory(c);
                setNewCategory("");
              }
            }}
          >
            <input
              aria-label="新分类名称"
              maxLength={120}
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="新分类名称"
            />
            <button disabled={!newCategory.trim()}>＋ 新建分类</button>
          </form>
        </aside>
        <main>
          <div className="prompt-filters">
            <label className="prompt-search">
              <Search size={17} />
              <input
                aria-label="搜索提示词"
                placeholder="搜索提示词、标题、标签或备注…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              aria-label="提示词来源"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">全部来源</option>
              {sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="prompt-batch">
            <label>
              <input
                type="checkbox"
                checked={
                  filtered.length > 0 &&
                  filtered.every((e) => selected.includes(e.id))
                }
                onChange={(e) =>
                  setSelected(e.target.checked ? filtered.map((e) => e.id) : [])
                }
              />
              选择当前结果
            </label>
            <span>
              {selected.length
                ? `已选择 ${selected.length} 条`
                : `${filtered.length} 条`}
            </span>
            <select
              aria-label="提示词导出格式"
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
            >
              <option value="json">JSON（完整备份）</option>
              <option value="md">Markdown</option>
              <option value="txt">纯文本</option>
            </select>
            <button
              className="button secondary"
              disabled={!filtered.length}
              onClick={() => {
                const rows = selected.length
                  ? filtered.filter((e) => selected.includes(e.id))
                  : filtered;
                downloadFile(
                  `提示词库-${new Date().toISOString().slice(0, 10)}.${format}`,
                  exportPromptEntries(rows, format),
                  format === "json"
                    ? "application/json"
                    : "text/plain;charset=utf-8",
                );
                onNotify(`已导出 ${rows.length} 条。`);
              }}
            >
              <Download size={15} />
              {selected.length ? "导出所选" : "导出当前结果"}
            </button>
          </div>
          <div className="prompt-reuse">
            <label>
              放入画布的目标项目
              <select
                aria-label="提示词目标项目"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">选择项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <small>模板创建图片反推节点；成果创建可编辑文本节点。</small>
          </div>
          {filtered.length ? (
            <div className="prompt-grid">
              {filtered.slice(0, limit).map((entry) => (
                <article className="prompt-card" key={entry.id}>
                  <div className="prompt-card-top">
                    <input
                      aria-label={`选择 ${entry.title}`}
                      type="checkbox"
                      checked={selected.includes(entry.id)}
                      onChange={(e) =>
                        setSelected((ids) =>
                          e.target.checked
                            ? [...ids, entry.id]
                            : ids.filter((id) => id !== entry.id),
                        )
                      }
                    />
                    <span>
                      {entry.kind === "template" ? "反推模板" : "提示词成果"}
                    </span>
                    <button
                      aria-label={`${entry.favorite ? "取消收藏" : "收藏"} ${entry.title}`}
                      aria-pressed={entry.favorite}
                      onClick={() =>
                        patch(entry, { favorite: !entry.favorite })
                      }
                    >
                      <Star
                        size={17}
                        fill={entry.favorite ? "currentColor" : "none"}
                      />
                    </button>
                  </div>
                  <button
                    className="prompt-card-content"
                    onClick={() => setEditing(entry)}
                  >
                    {entry.preview ? (
                      <img src={entry.preview} alt={entry.title} />
                    ) : (
                      <div className="prompt-card-excerpt">
                        <BookOpen size={21} />
                        <p>{entry.prompt.slice(0, 260)}</p>
                      </div>
                    )}
                    <h3>{entry.title}</h3>
                  </button>
                  <p className="prompt-card-meta">
                    {entry.category || "未分类"} ·{" "}
                    {entry.sourceTool || "手动录入"}
                  </p>
                  <div className="prompt-tags">
                    {entry.tags.map((tag) => (
                      <button key={tag} onClick={() => setQuery(tag)}>
                        #{tag}
                      </button>
                    ))}
                  </div>
                  <footer>
                    {entry.deletedAt ? (
                      <button
                        onClick={() => patch(entry, { deletedAt: undefined })}
                      >
                        恢复
                      </button>
                    ) : (
                      <>
                        <button onClick={() => void copy(entry)}>复制</button>
                        <button onClick={() => setEditing(entry)}>编辑</button>
                        <button
                          disabled={!projects.some((p) => p.id === target)}
                          onClick={() => {
                            onUpdate((s) =>
                              usePromptOnCanvas(s, entry, target),
                            );
                            onNotify("已放入画布，尚未调用模型。");
                          }}
                        >
                          放入画布
                        </button>
                        <button
                          onClick={() => patch(entry, { deletedAt: now() })}
                        >
                          移入回收站
                        </button>
                      </>
                    )}
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <div className="prompt-empty">
              <BookOpen size={32} />
              <h3>还没有符合条件的提示词</h3>
              <p>手动录入、导入 JSON，或在画布上收藏反推结果。</p>
            </div>
          )}
          {filtered.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((v) => v + 60)}
            >
              加载更多
            </button>
          )}
        </main>
      </div>
      {editing && (
        <PromptEditor
          key={editing.id}
          entry={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSave={(entry) => {
            onUpdate((s) => savePromptEntry(s, entry));
            setEditing(null);
            onNotify("已保存到本机提示词库。");
          }}
        />
      )}
    </section>
  );
}
