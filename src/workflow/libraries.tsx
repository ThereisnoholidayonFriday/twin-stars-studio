import { useEffect, useRef, useState } from "react";
import { canUseModelFor } from "./model-capabilities";
import {
  ArrowLeft,
  BookOpen,
  Download,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Search,
  Star,
  Upload,
  X,
  Palette,
  Copy,
} from "lucide-react";
import { api, uploads, states } from "./api";
import type { Dispatch } from "./Workspace";
import type {
  Action,
  BrandSummary,
  FileResult,
  LibraryImpact,
  LibraryItem,
  LibraryMetadata,
  LibraryType,
  Project,
  ProjectFile,
  Workspace,
} from "./types";
import "./libraries.css";
import { AttachmentCard } from "./AttachmentCards";
import { BrandCatalog } from "./BrandCatalog";
type UploadFile = { name: string; data: string; group?: string };
const titles = {
  assets: "公共资产库",
  brands: "品牌规范",
  prompts: "提示词库",
  skills: "Skill",
};
const statusOf = (i: { deleted?: boolean; archived?: boolean }) =>
  i.deleted ? "deleted" : i.archived ? "archived" : "active";
const latestRows = (rows: LibraryItem[]) =>
  rows.filter((i) => !rows.some((v) => v.id === i.id && v.version > i.version));
const tagsOf = (i: LibraryItem) =>
  i.tags
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter(Boolean);
function Modal({
  title,
  close,
  children,
  inline = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  inline?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  if (inline)
    return (
      <section className="brand-detail-page">
        <button className="bl-back" type="button" onClick={close}>
          <ArrowLeft size={15} />
          全部品牌
        </button>
        <header className="bl-heading">
          <h1>{title}</h1>
          <p>品牌文件与设计规范独立保存，随时应用到创作项目。</p>
        </header>
        {children}
      </section>
    );
  return (
    <dialog
      className="library-dialog"
      aria-label={title}
      ref={ref}
      onCancel={close}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label="关闭" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function FilePreview({
  item,
  file,
  projectId,
}: {
  item?: LibraryItem;
  file?: ProjectFile;
  projectId?: string;
}) {
  const [result, setResult] = useState<FileResult>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setResult(undefined);
    setError("");
    if (file)
      void api
        .call<FileResult>(
          projectId ? "file.read" : "library.read",
          projectId
            ? { projectId, fileId: file.id }
            : { id: item?.id, version: item?.version, fileId: file.id },
        )
        .then((r) => {
          if (active) setResult(r);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [item?.id, item?.version, file?.id, projectId]);
  return (
    <div className="library-preview">
      {result?.source ? (
        <img
          loading="lazy"
          src={result.source}
          alt={file?.label || file?.name || item?.name}
        />
      ) : (
        <>
          <FileText size={30} />
          {error ? (
            <small>{error}</small>
          ) : result?.content ? (
            <p>{result.content.slice(0, 220)}</p>
          ) : (
            <small>
              {file
                ? result
                  ? "原始文件已保存"
                  : "正在读取预览…"
                : "暂无参考图"}
            </small>
          )}
        </>
      )}
    </div>
  );
}
function StatusTabs({
  status,
  setStatus,
  rows,
}: {
  status: string;
  setStatus: (s: string) => void;
  rows: { deleted?: boolean; archived?: boolean }[];
}) {
  return (
    <nav className="library-status" aria-label="资料状态">
      {[
        ["active", "使用中"],
        ["archived", "已归档"],
        ["deleted", "回收站"],
      ].map(([id, label]) => (
        <button
          key={id}
          aria-pressed={status === id}
          onClick={() => setStatus(id)}
        >
          {label}
          <span>{rows.filter((r) => statusOf(r) === id).length}</span>
        </button>
      ))}
    </nav>
  );
}
export function RichLibraries({
  type,
  workspace,
  project,
  act,
}: {
  type: LibraryType;
  workspace?: Workspace;
  project?: Project;
  act: Dispatch;
}) {
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("active"),
    [filter, setFilter] = useState("all"),
    [category, setCategory] = useState(""),
    [folder, setFolder] = useState(""),
    [source, setSource] = useState("");
  const [selection, setSelection] = useState<string[]>([]),
    [editing, setEditing] = useState<Partial<LibraryItem> | null>(null),
    [newFiles, setNewFiles] = useState<UploadFile[]>([]),
    [target, setTarget] = useState(project?.id || ""),
    [format, setFormat] = useState("json");
  const [baseVersion, setBaseVersion] = useState<number>();
  const [limit, setLimit] = useState(60);
  const [references, setReferences] = useState<
    { projectId: string; name: string; version: number; archived: boolean }[]
  >([]);
  const [batchEdit, setBatchEdit] = useState(false),
    [batchCategory, setBatchCategory] = useState(""),
    [batchFolder, setBatchFolder] = useState(""),
    [batchTags, setBatchTags] = useState("");
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [impact, setImpact] = useState<LibraryImpact | null>(null),
    [options, setOptions] = useState<Record<string, string[]>>({}),
    [newCategory, setNewCategory] = useState(""),
    [newFolder, setNewFolder] = useState("");
  const [summary, setSummary] = useState<BrandSummary | null>(null),
    [adopt, setAdopt] = useState({ layout: true, colors: true }),
    [modelId, setModelId] = useState(""),
    [summarizing, setSummarizing] = useState(false);
  const versions = (workspace?.libraries || []).filter((i) => i.type === type),
    rows = latestRows(versions);
  const categories = [
    ...new Set([
      ...(options[type + ".categories"] || []),
      ...rows.map((i) => i.category).filter(Boolean),
    ]),
  ].sort();
  const folders = [
    ...new Set([
      ...(options[type + ".folders"] || []),
      ...rows.map((i) => i.metadata?.folder || "").filter(Boolean),
    ]),
  ].sort();
  const filtered = rows
    .filter(
      (i) =>
        statusOf(i) === status &&
        (!category ||
          (category === "__none" ? !i.category : i.category === category)) &&
        (!folder ||
          i.metadata?.folder === folder ||
          i.metadata?.folder?.startsWith(folder + "/")) &&
        (!source || i.metadata?.sourceTool === source) &&
        (filter !== "favorites" || i.metadata?.favorite) &&
        (!["prompt", "template"].includes(filter) ||
          (i.metadata?.kind || "prompt") === filter) &&
        [i.name, i.text, i.tags, i.category, i.metadata?.notes]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const selected = filtered.filter((i) => selection.includes(i.id));
  const projects = (workspace?.projects || []).filter(
    (p) => !p.archived && !p.deleted,
  );
  useEffect(() => {
    void api
      .call<Record<string, string[]>>("library.options")
      .then(setOptions)
      .catch((e) => setError(e.message));
  }, [type]);
  useEffect(() => {
    setSelection([]);
    setLimit(60);
  }, [query, status, filter, category, folder, source]);
  const perform = async (fn: () => Promise<unknown>, message = "") => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await fn();
      if (message) setNotice(message);
      return result;
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  const open = (item?: LibraryItem) => {
    setBaseVersion(item?.version);
    setReferences([]);
    if (item)
      void api
        .call<typeof references>("library.references", { id: item.id })
        .then(setReferences)
        .catch((e) => setError(e.message));
    setEditing(
      item
        ? structuredClone(item)
        : {
            name: "",
            text: "",
            category: category === "__none" ? "" : category,
            tags: "",
            files: [],
            metadata: {
              folder,
              kind: filter === "template" ? "template" : "prompt",
            },
          },
    );
    setNewFiles([]);
    setSummary(null);
    setError("");
  };
  const patch = (change: Partial<LibraryItem>) =>
    setEditing((old) => (old ? { ...old, ...change } : old));
  const meta = (change: LibraryMetadata) =>
    setEditing((old) =>
      old ? { ...old, metadata: { ...old.metadata, ...change } } : old,
    );
  const save = async () => {
    if (!editing) return;
    const result = await perform(
      () =>
        act("library.save", {
          ...editing,
          type,
          expectedVersion: baseVersion,
          restoreVersion: editing.version,
          keepFileIds: editing.files?.map((f) => f.id),
          uploads: newFiles,
        }),
      "已保存资料版本",
    );
    if (result) {
      setEditing(null);
      setNewFiles([]);
    }
  };
  const updateStatus = (ids: string[], next: string) =>
    perform(
      () => act("library.status", { ids, status: next }),
      next === "active" ? "已恢复" : "已保留原件，可随时恢复",
    );
  const apply = async (items: LibraryItem[]) => {
    if (!target || !items.length) return;
    if (type === "brands" && items.length === 1) {
      const result = await perform(() =>
        api.call<LibraryImpact>("library.previewApply", {
          projectId: target,
          id: items[0].id,
          version: items[0].version,
        }),
      );
      if (result) setImpact(result as LibraryImpact);
    } else
      await perform(async () => {
        for (const item of items)
          await act("library.apply", {
            projectId: target,
            id: item.id,
            version: item.version,
          });
      }, "已将所选版本复制到目标项目");
  };
  const exportRows = (
    items: LibraryItem[],
    chosenFormat = type === "prompts" ? format : "zip",
  ) =>
    perform(
      () =>
        act("library.export", {
          ids: items.map((i) => i.id),
          format: chosenFormat,
        }),
      "导出已准备好",
    );
  const copy = async (item: LibraryItem) =>
    perform(async () => {
      await navigator.clipboard.writeText(
        item.text +
          (item.metadata?.negativePrompt
            ? "\n\n负向提示词：\n" + item.metadata.negativePrompt
            : ""),
      );
    }, "已复制完整提示词");
  const organize = (kind: "categories" | "folders", name: string) =>
    perform(async () => {
      const result = await act("library.organize", { type, kind, name });
      setOptions(result as Record<string, string[]>);
      if (kind === "categories") {
        setCategory(name.trim());
        setNewCategory("");
      } else {
        setFolder(name.trim());
        setNewFolder("");
      }
    });
  const imports = async (files: File[]) => {
    await perform(async () => {
      const values = await uploads(files);
      for (const file of values)
        await act("library.save", {
          type: "assets",
          name: file.name,
          category: category === "__none" ? "" : category,
          metadata: { folder },
          uploads: [file],
        });
    }, "素材已导入本地资产库");
  };
  const addFiles = async (files: File[], group: string) => {
    try {
      const values = await uploads(files);
      setNewFiles((previous) => [
        ...previous,
        ...values.map((f) => ({ ...f, group })),
      ]);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const isReadonly = !!editing && statusOf(editing) !== "active";
  return (
    <section
      className={
        "resource-page " + (type === "brands" ? "brand-reference-page" : "")
      }
      aria-label={titles[type]}
    >
      {type === "brands" && notice && (
        <p role="status" className="library-message">
          {notice}
        </p>
      )}
      {type === "brands" && error && !editing && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {type === "brands" && !editing && (
        <BrandCatalog
          rows={rows}
          status={status}
          setStatus={setStatus}
          open={open}
          project={project}
          busy={busy}
          capture={() =>
            void perform(async () => {
              const item = await act("library.captureBrand", {
                projectId: project?.id,
              });
              open(item as LibraryItem);
            })
          }
        />
      )}
      {!["brands"].includes(type) && (
        <>
          <header className="resource-heading">
            <h1>{titles[type]}</h1>
            <div className="actions">
              {type === "assets" && (
                <label className="button primary">
                  <Upload size={16} />
                  导入素材
                  <input
                    aria-label="导入资产文件"
                    hidden
                    type="file"
                    multiple
                    disabled={busy}
                    onChange={(e) => {
                      void imports(Array.from(e.target.files || []));
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
              {type === "prompts" && (
                <label className="button">
                  <Upload size={16} />
                  导入 JSON
                  <input
                    aria-label="导入提示词 JSON"
                    hidden
                    type="file"
                    accept=".json"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file)
                        void perform(async () => {
                          const result = (await act("library.import", {
                            type,
                            text: await file.text(),
                          })) as { imported: number; skipped: number };
                          setNotice(
                            `已导入 ${result.imported} 条，跳过 ${result.skipped} 条重复内容`,
                          );
                        });
                    }}
                  />
                </label>
              )}
              {type === "brands" && project && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      const item = (await act("library.captureBrand", {
                        projectId: project.id,
                      })) as LibraryItem;
                      open(item);
                    }, "项目规范已保存为独立品牌")
                  }
                >
                  保存项目规范为品牌
                </button>
              )}
              <button onClick={() => open()} disabled={busy}>
                <Plus size={16} />
                {type === "brands"
                  ? "新建品牌"
                  : type === "prompts"
                    ? "手动录入"
                    : "新建资料"}
              </button>
            </div>
          </header>
          <StatusTabs rows={rows} status={status} setStatus={setStatus} />
          {notice && (
            <p className="library-message" role="status">
              {notice}
            </p>
          )}
          {error && !editing && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="resource-body">
            <aside className="resource-filters" aria-label="资料分类">
              {type === "prompts" && (
                <>
                  <h3>内容</h3>
                  {[
                    ["all", "全部内容"],
                    ["recent", "最近添加"],
                    ["favorites", "我的收藏"],
                    ["template", "反推模板"],
                    ["prompt", "提示词成果"],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      aria-pressed={filter === id}
                      onClick={() => setFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                  <hr />
                </>
              )}
              <h3>分类</h3>
              <button aria-pressed={!category} onClick={() => setCategory("")}>
                全部分类
              </button>
              <button
                aria-pressed={category === "__none"}
                onClick={() => setCategory("__none")}
              >
                未分类
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void organize("categories", newCategory);
                }}
              >
                <input
                  aria-label="新分类名称"
                  placeholder="新分类名称"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                />
                <button disabled={!newCategory.trim() || busy}>新建分类</button>
              </form>
              {type === "assets" && (
                <>
                  <hr />
                  <h3>资料文件夹</h3>
                  <button aria-pressed={!folder} onClick={() => setFolder("")}>
                    全部文件夹
                  </button>
                  {folders.map((f) => (
                    <button
                      key={f}
                      aria-pressed={folder === f}
                      onClick={() => setFolder(f)}
                    >
                      <FolderOpen size={14} />
                      {f}
                    </button>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void organize("folders", newFolder);
                    }}
                  >
                    <input
                      aria-label="新文件夹名称"
                      placeholder="文件夹 / 子文件夹"
                      value={newFolder}
                      onChange={(e) => setNewFolder(e.target.value)}
                    />
                    <button disabled={!newFolder.trim() || busy}>
                      新建文件夹
                    </button>
                  </form>
                </>
              )}
            </aside>
            <div className="resource-results">
              <div className="resource-toolbar">
                <label className="resource-search">
                  <Search size={16} />
                  <input
                    aria-label="搜索库资料"
                    placeholder="搜索名称、正文、标签或备注"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                {type === "prompts" && (
                  <select
                    aria-label="提示词来源"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value="">全部来源</option>
                    {[
                      ...new Set(
                        rows.map((i) => i.metadata?.sourceTool).filter(Boolean),
                      ),
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="resource-batch">
                <label className="check-row">
                  <input
                    type="checkbox"
                    aria-label="选择当前结果"
                    checked={
                      !!filtered.length &&
                      filtered.every((i) => selection.includes(i.id))
                    }
                    onChange={(e) =>
                      setSelection(
                        e.target.checked ? filtered.map((i) => i.id) : [],
                      )
                    }
                  />
                  选择当前结果
                </label>
                <span>
                  {selection.length
                    ? `已选择 ${selected.length} 项`
                    : `${filtered.length} 项`}
                </span>
                {type === "prompts" && (
                  <select
                    aria-label="提示词导出格式"
                    value={format}
                    onChange={(e) => setFormat(e.target.value)}
                  >
                    <option value="json">JSON（完整备份）</option>
                    <option value="md">Markdown</option>
                    <option value="txt">纯文本</option>
                  </select>
                )}
                <button
                  disabled={busy || !filtered.length}
                  onClick={() =>
                    void exportRows(selected.length ? selected : filtered)
                  }
                >
                  <Download size={14} />
                  {selected.length ? "导出所选" : "导出当前结果"}
                </button>
                {!!selected.length && (
                  <>
                    {status === "active" && (
                      <button
                        disabled={busy}
                        onClick={() => setBatchEdit(true)}
                      >
                        整理分类与标签
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        void updateStatus(
                          selection,
                          status === "active" ? "archived" : "active",
                        )
                      }
                    >
                      {status === "active" ? "归档所选" : "恢复所选"}
                    </button>
                    {status !== "deleted" && (
                      <button
                        disabled={busy}
                        onClick={() => void updateStatus(selection, "deleted")}
                      >
                        移到回收站
                      </button>
                    )}
                  </>
                )}
              </div>
              <div className="resource-reuse">
                <label>
                  目标项目
                  <select
                    aria-label="资料目标项目"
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
                <button
                  disabled={
                    busy || !target || !selected.length || status !== "active"
                  }
                  onClick={() => void apply(selected)}
                >
                  {type === "brands" ? "预览并应用所选" : "添加所选到项目"}
                </button>
              </div>
              <div className="resource-grid">
                {filtered.slice(0, limit).map((item) => (
                  <article className="resource-card" key={item.id}>
                    <div className="resource-card-top">
                      <input
                        type="checkbox"
                        aria-label={`选择 ${item.name}`}
                        checked={selection.includes(item.id)}
                        onChange={(e) =>
                          setSelection((ids) =>
                            e.target.checked
                              ? [...ids, item.id]
                              : ids.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <span>
                        {type === "prompts"
                          ? item.metadata?.kind === "template"
                            ? "反推模板"
                            : "提示词成果"
                          : `v${item.version}`}
                      </span>
                      {type === "prompts" && (
                        <button
                          aria-label={`${item.metadata?.favorite ? "取消收藏" : "收藏"} ${item.name}`}
                          aria-pressed={!!item.metadata?.favorite}
                          disabled={busy || status !== "active"}
                          onClick={() =>
                            void perform(() =>
                              act("library.save", {
                                ...item,
                                expectedVersion: item.version,
                                metadata: {
                                  ...item.metadata,
                                  favorite: !item.metadata?.favorite,
                                },
                              }),
                            )
                          }
                        >
                          <Star
                            size={16}
                            fill={
                              item.metadata?.favorite ? "currentColor" : "none"
                            }
                          />
                        </button>
                      )}
                    </div>
                    <button
                      className="resource-card-open"
                      aria-label={`查看 ${item.name}`}
                      onClick={() => open(item)}
                    >
                      {item.files.some((f) => f.mime.startsWith("image/")) ? (
                        <FilePreview
                          item={item}
                          file={item.files.find((f) =>
                            f.mime.startsWith("image/"),
                          )}
                        />
                      ) : type === "brands" ? (
                        <div className="brand-monogram">
                          <Palette size={28} />
                          <strong>{item.name.slice(0, 2)}</strong>
                          <div>
                            {(
                              item.metadata?.colors?.match(
                                /#[0-9a-f]{6}\b/gi,
                              ) || []
                            )
                              .slice(0, 6)
                              .map((c, n) => (
                                <i key={c + n} style={{ background: c }} />
                              ))}
                          </div>
                        </div>
                      ) : (
                        <div className="resource-excerpt">
                          <BookOpen size={24} />
                          <p>{item.text.slice(0, 180) || "打开查看原始文件"}</p>
                        </div>
                      )}
                      <h3>{item.name}</h3>
                    </button>
                    <p className="resource-meta">
                      {item.category || "未分类"}
                      {item.metadata?.folder
                        ? " / " + item.metadata.folder
                        : ""}{" "}
                      ·{" "}
                      {type === "brands"
                        ? `${item.files.filter((f) => f.group === "manual" || !f.group).length} 份手册 · ${item.files.filter((f) => f.group === "font").length} 份字体 · ${item.files.filter((f) => f.group === "logo").length} 份标志`
                        : type === "prompts"
                          ? item.metadata?.sourceTool || "手动录入"
                          : `${item.files.length} 个文件`}
                    </p>
                    <div className="resource-tags">
                      {tagsOf(item).map((tag) => (
                        <button key={tag} onClick={() => setQuery(tag)}>
                          #{tag}
                        </button>
                      ))}
                    </div>
                    <footer>
                      {status === "active" ? (
                        <>
                          <button
                            disabled={busy || !target}
                            onClick={() => void apply([item])}
                          >
                            {type === "brands" ? "应用前预览" : "添加到项目"}
                          </button>
                          {type === "prompts" ? (
                            <button onClick={() => void copy(item)}>
                              <Copy size={14} />
                              复制
                            </button>
                          ) : (
                            <button
                              disabled={busy}
                              onClick={() => void exportRows([item])}
                            >
                              导出
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => void updateStatus([item.id], "active")}
                        >
                          恢复
                        </button>
                      )}
                    </footer>
                  </article>
                ))}
              </div>
              {filtered.length > limit && (
                <button onClick={() => setLimit((n) => n + 60)}>
                  加载更多（剩余 {filtered.length - limit} 项）
                </button>
              )}
              {!filtered.length && (
                <div className="resource-empty">
                  {type === "brands" ? (
                    <Palette size={32} />
                  ) : type === "assets" ? (
                    <ImageIcon size={32} />
                  ) : (
                    <BookOpen size={32} />
                  )}
                  <h2>
                    {query
                      ? "没有匹配的内容"
                      : status === "active"
                        ? type === "assets"
                          ? "把素材放进来"
                          : type === "brands"
                            ? "创建第一个品牌"
                            : "收藏值得复用的提示词"
                        : status === "archived"
                          ? "没有已归档资料"
                          : "回收站为空"}
                  </h2>
                  <p>
                    {status === "active"
                      ? type === "assets"
                        ? "导入图片与文件，按分类、文件夹和标签整理。"
                        : type === "brands"
                          ? "品牌手册、字体、Logo 与设计规范保存在一起。"
                          : "支持提示词成果、反推模板和参考图。"
                      : "归档与回收站中的原件仍然保留。"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {editing && (
        <Modal
          inline={type === "brands"}
          title={
            editing.id
              ? `${titles[type]} · ${editing.name}`
              : type === "brands"
                ? "新建品牌"
                : type === "prompts"
                  ? "收录提示词"
                  : "新建资料"
          }
          close={() => {
            if (!busy && !summarizing) setEditing(null);
          }}
        >
          {editing.id &&
            editing.files?.some((f) => f.mime.startsWith("image/")) && (
              <FilePreview
                item={editing as LibraryItem}
                file={editing.files.find((f) => f.mime.startsWith("image/"))}
              />
            )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {editing.id && (
              <div className="resource-version">
                <label>
                  历史版本
                  <select
                    value={editing.version}
                    disabled={busy || summarizing}
                    onChange={(e) => {
                      setEditing(
                        structuredClone(
                          versions.find(
                            (i) =>
                              i.id === editing.id &&
                              i.version === Number(e.target.value),
                          )!,
                        ),
                      );
                      setNewFiles([]);
                      setSummary(null);
                    }}
                  >
                    {versions
                      .filter((i) => i.id === editing.id)
                      .map((i) => (
                        <option key={i.version} value={i.version}>
                          v{i.version} ·{" "}
                          {i.updatedAt
                            ? new Date(i.updatedAt).toLocaleDateString()
                            : ""}
                        </option>
                      ))}
                  </select>
                </label>
                <span>保存为新版本，已引用的项目保留原版本。</span>
              </div>
            )}
            <fieldset disabled={busy || summarizing || isReadonly}>
              <div className="two-fields">
                <label>
                  {type === "brands"
                    ? "品牌名称"
                    : type === "prompts"
                      ? "标题"
                      : "名称"}
                  <input
                    required
                    value={editing.name || ""}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </label>
                {type === "prompts" && (
                  <label>
                    类型
                    <select
                      value={editing.metadata?.kind || "prompt"}
                      onChange={(e) => meta({ kind: e.target.value })}
                    >
                      <option value="prompt">提示词收藏 · 保存好结果</option>
                      <option value="template">反推模板 · 指导图片分析</option>
                    </select>
                  </label>
                )}
              </div>
              <div className="two-fields">
                <label>
                  分类
                  <input
                    list="library-categories"
                    value={editing.category || ""}
                    onChange={(e) => patch({ category: e.target.value })}
                  />
                  <datalist id="library-categories">
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </datalist>
                </label>
                <label>
                  标签（逗号分隔）
                  <input
                    value={editing.tags || ""}
                    onChange={(e) => patch({ tags: e.target.value })}
                  />
                </label>
              </div>
              {type === "assets" && (
                <label>
                  资料文件夹
                  <input
                    list="library-folders"
                    value={editing.metadata?.folder || ""}
                    onChange={(e) => meta({ folder: e.target.value })}
                  />
                  <datalist id="library-folders">
                    {folders.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </datalist>
                </label>
              )}
              {type === "brands" && (
                <div className="two-fields">
                  <label>
                    排版与留白
                    <textarea
                      rows={6}
                      value={editing.metadata?.layout || ""}
                      onChange={(e) => meta({ layout: e.target.value })}
                    />
                  </label>
                  <label>
                    色彩与背景
                    <textarea
                      rows={6}
                      value={editing.metadata?.colors || ""}
                      onChange={(e) => meta({ colors: e.target.value })}
                    />
                  </label>
                </div>
              )}
              <label>
                {type === "prompts"
                  ? editing.metadata?.kind === "template"
                    ? "反推模板正文"
                    : "提示词正文"
                  : type === "brands"
                    ? "其他品牌说明与产品保护要求"
                    : "资料说明"}
                <textarea
                  required={type === "prompts"}
                  rows={type === "prompts" ? 8 : 3}
                  value={editing.text || ""}
                  onChange={(e) => patch({ text: e.target.value })}
                />
              </label>
              {type === "prompts" && (
                <>
                  <label>
                    负向提示词（可选）
                    <textarea
                      rows={2}
                      value={editing.metadata?.negativePrompt || ""}
                      onChange={(e) => meta({ negativePrompt: e.target.value })}
                    />
                  </label>
                  <div className="two-fields">
                    <label>
                      来源
                      <input
                        value={editing.metadata?.sourceTool || ""}
                        onChange={(e) => meta({ sourceTool: e.target.value })}
                      />
                    </label>
                    <label>
                      来源链接
                      <input
                        type="url"
                        value={editing.metadata?.sourceUrl || ""}
                        onChange={(e) => meta({ sourceUrl: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    备注
                    <textarea
                      rows={2}
                      value={editing.metadata?.notes || ""}
                      onChange={(e) => meta({ notes: e.target.value })}
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={!!editing.metadata?.favorite}
                      onChange={(e) => meta({ favorite: e.target.checked })}
                    />
                    加入我的收藏
                  </label>
                </>
              )}
              <div className="library-file-groups">
                {(type === "brands"
                  ? [
                      ["manual", "品牌规范文档"],
                      ["font", "字体包文件"],
                      ["logo", "Logo 与标志文件"],
                    ]
                  : [["reference", type === "prompts" ? "参考图" : "素材文件"]]
                ).map(([group, label]) => (
                  <section key={group}>
                    <h3>{label}</h3>
                    <label className="button">
                      <Upload size={14} />
                      上传{label}
                      <input
                        aria-label={`上传${label}`}
                        type="file"
                        hidden
                        multiple
                        accept={
                          group === "font"
                            ? ".ttf,.otf,.ttc,.woff,.woff2,.zip"
                            : type === "prompts"
                              ? "image/*"
                              : undefined
                        }
                        onChange={(e) => {
                          void addFiles(
                            Array.from(e.target.files || []),
                            group,
                          );
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <div
                      className="attachment-strip"
                      aria-label={label + "文件列表"}
                    >
                      {(editing.files || [])
                        .filter(
                          (f) =>
                            (f.group ||
                              (type === "brands" ? "manual" : "reference")) ===
                            group,
                        )
                        .map((f) => (
                          <AttachmentCard
                            key={f.id}
                            file={f}
                            item={editing as LibraryItem}
                            onDownload={() =>
                              void perform(() =>
                                act("library.read", {
                                  id: editing.id,
                                  version: editing.version,
                                  fileId: f.id,
                                  download: true,
                                }),
                              )
                            }
                            onRemove={
                              isReadonly
                                ? undefined
                                : () =>
                                    patch({
                                      files: editing.files?.filter(
                                        (v) => v.id !== f.id,
                                      ),
                                    })
                            }
                          />
                        ))}
                      {newFiles
                        .filter((f) => f.group === group)
                        .map((f, n) => (
                          <AttachmentCard
                            key={f.name + n}
                            pending={f}
                            onRemove={() =>
                              setNewFiles((prev) => prev.filter((v) => v !== f))
                            }
                          />
                        ))}
                    </div>
                  </section>
                ))}
              </div>
            </fieldset>
            {type === "brands" && editing.id && !isReadonly && (
              <section className="brand-summary">
                <h3>读取品牌手册</h3>
                <div className="actions">
                  <select
                    aria-label="品牌规范总结模型"
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    disabled={summarizing}
                  >
                    <option value="">选择文字或视觉理解模型</option>
                    {workspace?.settings.models
                      .filter((m) => canUseModelFor(m, "text"))
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                  {summarizing ? (
                    <button
                      type="button"
                      onClick={() =>
                        void api.call("library.cancelSummary", {
                          id: editing.id,
                        })
                      }
                    >
                      停止总结
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!modelId || busy || newFiles.length > 0}
                      onClick={async () => {
                        setSummarizing(true);
                        setError("");
                        try {
                          setSummary(
                            await api.call<BrandSummary>("library.summarize", {
                              id: editing.id,
                              version: editing.version,
                              modelId,
                            }),
                          );
                          setAdopt({ layout: true, colors: true });
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setSummarizing(false);
                        }
                      }}
                    >
                      读取并总结规范
                    </button>
                  )}
                </div>
                <p className="muted">
                  先保存上传的手册。总结先供预览，采用后仍可编辑。
                </p>
                {summarizing && <p role="status">正在读取已保存手册…</p>}
                {summary && (
                  <div className="brand-summary-preview">
                    <h3>品牌规范总结预览</h3>
                    {(["layout", "colors"] as const).map((key) => (
                      <div key={key}>
                        <label className="check-row">
                          <input
                            type="checkbox"
                            checked={adopt[key]}
                            onChange={(e) =>
                              setAdopt({ ...adopt, [key]: e.target.checked })
                            }
                          />
                          {key === "layout"
                            ? "采用排版与留白"
                            : "采用色彩与背景"}
                        </label>
                        <pre>{summary[key] || "未提取到有依据的规则"}</pre>
                      </div>
                    ))}
                    <ul>
                      {summary.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                    <details>
                      <summary>来源文件与版本</summary>
                      {summary.sources.map((s) => (
                        <p key={s.fileId}>
                          {s.name} · {s.version}
                        </p>
                      ))}
                    </details>
                    <button
                      type="button"
                      onClick={() => {
                        meta({
                          ...(adopt.layout ? { layout: summary.layout } : {}),
                          ...(adopt.colors ? { colors: summary.colors } : {}),
                          summary,
                        });
                        setSummary(null);
                      }}
                    >
                      采用勾选结论
                    </button>
                  </div>
                )}
                {editing.metadata?.summary && (
                  <details>
                    <summary>已保存总结的来源</summary>
                    {editing.metadata.summary.sources.map((s) => (
                      <p key={s.fileId}>
                        {s.name} · {s.version}
                      </p>
                    ))}
                  </details>
                )}
              </section>
            )}
            {type === "brands" && editing.id && (
              <section className="brand-apply-panel">
                <h3>应用到项目</h3>
                <div className="actions">
                  <select
                    aria-label="品牌目标项目"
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
                  <button
                    type="button"
                    disabled={
                      busy ||
                      isReadonly ||
                      !target ||
                      baseVersion !== editing.version ||
                      !!newFiles.length ||
                      JSON.stringify(editing) !==
                        JSON.stringify(
                          versions.find(
                            (v) =>
                              v.id === editing.id &&
                              v.version === editing.version,
                          ),
                        )
                    }
                    onClick={() => void apply([editing as LibraryItem])}
                  >
                    预览应用影响
                  </button>
                </div>
                <small>
                  应用已保存的版本；编辑后请先保存。项目继续使用各自的规范副本。
                </small>
              </section>
            )}
            {editing.id && (
              <details className="library-provenance">
                <summary>来源与项目复用</summary>
                <p>
                  来源：
                  {editing.metadata?.sourceProjectName ||
                    editing.metadata?.sourceTool ||
                    "直接录入 / 导入"}
                </p>
                <p>
                  {editing.files?.length || 0} 份原件 · v{editing.version}
                </p>
                <h3>项目引用</h3>
                {references.length ? (
                  references.map((r) => (
                    <p key={r.projectId}>
                      {r.name} · v{r.version}
                      {r.archived ? " · 已归档" : ""}
                    </p>
                  ))
                ) : (
                  <p>尚无项目引用</p>
                )}
              </details>
            )}
            <footer className="library-dialog-footer">
              {editing.id && (
                <>
                  <button
                    type="button"
                    disabled={busy || summarizing}
                    onClick={() =>
                      void perform(async () => {
                        await act("library.status", {
                          ids: [editing.id],
                          status: isReadonly ? "active" : "archived",
                        });
                        setEditing(null);
                      })
                    }
                  >
                    {isReadonly ? "恢复" : "归档"}
                  </button>
                  {!isReadonly && (
                    <button
                      type="button"
                      disabled={busy || summarizing}
                      onClick={() =>
                        void perform(async () => {
                          await act("library.status", {
                            ids: [editing.id],
                            status: "deleted",
                          });
                          setEditing(null);
                        })
                      }
                    >
                      移到回收站
                    </button>
                  )}
                  {type === "brands" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void exportRows([editing as LibraryItem])}
                    >
                      导出品牌
                    </button>
                  )}
                  {type === "brands" && !isReadonly && (
                    <button
                      type="button"
                      disabled={busy || summarizing}
                      onClick={() =>
                        void perform(async () => {
                          const item = (await act("library.duplicate", {
                            id: editing.id,
                          })) as LibraryItem;
                          open(item);
                        }, "品牌副本与原文件已保存")
                      }
                    >
                      创建副本
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                disabled={busy || summarizing}
                onClick={() => setEditing(null)}
              >
                取消
              </button>
              {!isReadonly && (
                <button
                  className="primary"
                  disabled={busy || summarizing || !editing.name?.trim()}
                >
                  {busy ? "保存中…" : "保存版本"}
                </button>
              )}
            </footer>
          </form>
        </Modal>
      )}
      {batchEdit && (
        <Modal title="整理所选资料" close={() => setBatchEdit(false)}>
          <p>修改 {selected.length} 项。留空的字段保持原值。</p>
          <label>
            分类
            <input
              value={batchCategory}
              onChange={(e) => setBatchCategory(e.target.value)}
            />
          </label>
          {type === "assets" && (
            <label>
              资料文件夹
              <input
                value={batchFolder}
                onChange={(e) => setBatchFolder(e.target.value)}
              />
            </label>
          )}
          <label>
            标签（替换）
            <input
              value={batchTags}
              onChange={(e) => setBatchTags(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await act("library.batchEdit", {
                  items: selected.map((i) => ({
                    id: i.id,
                    version: i.version,
                  })),
                  ...(batchCategory.trim()
                    ? { category: batchCategory.trim() }
                    : {}),
                  ...(batchFolder.trim() ? { folder: batchFolder.trim() } : {}),
                  ...(batchTags.trim() ? { tags: batchTags.trim() } : {}),
                });
                setBatchEdit(false);
              }, "所选资料已整理")
            }
          >
            保存所选
          </button>
          {error && <p className="error">{error}</p>}
        </Modal>
      )}
      {impact && (
        <Modal
          title={`品牌应用影响 · ${impact.projectName}`}
          close={() => setImpact(null)}
        >
          <div className="two-fields">
            <section>
              <h3>当前项目</h3>
              {impact.beforeText && (
                <pre className="brand-impact-text">{impact.beforeText}</pre>
              )}
              {impact.before.length ? (
                impact.before.map((f, i) => <p key={i}>{f}</p>)
              ) : (
                <p>尚未引用此品牌</p>
              )}
            </section>
            <section>
              <h3>拟应用 v{impact.version}</h3>
              <pre className="brand-impact-text">{impact.text}</pre>
              {impact.after.map((f, i) => (
                <p key={i}>{f}</p>
              ))}
            </section>
          </div>
          <p>
            仅更新此项目的品牌资料版本；已有图片与历史记录保留，方案需要重新核对。
          </p>
          <footer className="library-dialog-footer">
            <button onClick={() => setImpact(null)}>暂用当前版本</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await act("library.apply", {
                    projectId: impact.projectId,
                    id: impact.id,
                    version: impact.version,
                    expectedRevision: impact.revision,
                    expectedLibraryVersion: impact.version,
                  });
                  setImpact(null);
                }, "品牌资料已应用到所选项目")
              }
            >
              确认应用到项目
            </button>
          </footer>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
    </section>
  );
}

export function ProjectMaterials({
  workspace,
  openProject,
  act,
  initialProjectId = "",
}: {
  workspace?: Workspace;
  openProject: (id: string) => void;
  act: Dispatch;
  initialProjectId?: string;
}) {
  const productionProjects = (workspace?.projects || []).filter(p => p.kind !== "canvas");
  const [id, setId] = useState(initialProjectId),
    [project, setProject] = useState<Project>(),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("active"),
    [filter, setFilter] = useState("all"),
    [selection, setSelection] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [preview, setPreview] = useState<ProjectFile | null>(null),
    [label, setLabel] = useState("");
  const [collect, setCollect] = useState(false),
    [category, setCategory] = useState(""),
    [folder, setFolder] = useState(""),
    [tags, setTags] = useState(""),
    [role, setRole] = useState("product");
  const refresh = async () => {
    if (id)
      setProject(await api.call<Project>("project.get", { projectId: id }));
  };
  useEffect(() => {
    let live = true;
    setProject(undefined);
    setSelection([]);
    if (id)
      void api
        .call<Project>("project.get", { projectId: id })
        .then((p) => {
          if (live) setProject(p);
        })
        .catch((e) => setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);
  const perform = async (
    action: Action,
    input: Record<string, unknown>,
    message = "",
  ) => {
    setBusy(true);
    setError("");
    try {
      await act(action, { projectId: id, ...input });
      await refresh();
      if (message) setNotice(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const rows = (project?.files || []).filter((f) => f.kind !== "extracted"),
    adopted = new Set(Object.values(project?.adopted || {})),
    chosen =
      project?.run.jobs.filter((j) => adopted.has(j.id)).map((j) => j.fileId) ||
      [];
  const files = rows.filter(
    (f) =>
      statusOf(f) === status &&
      (filter === "all" ||
        (filter === "adopted" && chosen.includes(f.id)) ||
        f.kind === filter) &&
      (f.label || f.name).toLowerCase().includes(query.toLowerCase()),
  );
  const exportFiles = (ids: string[]) =>
    perform("files.export", { fileIds: ids }, "已准备好原文件导出");
  return (
    <section className="resource-page" aria-label="项目素材">
      <header className="resource-heading">
        <h1>项目素材{id && project ? " · " + project.name : ""}</h1>
        {id ? (
          <div className="actions">
            <button
              onClick={() => {
                setId("");
                setQuery("");
              }}
            >
              <ArrowLeft size={15} />
              全部项目
            </button>
            <button onClick={() => openProject(id)}>打开制作任务</button>
            <select
              aria-label="上传资料类别"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              {[
                ["product", "产品"],
                ["requirements", "图需"],
                ["reference", "参考图"],
                ["training", "培训文档"],
                ["custom", "自定义"],
              ].map(([v, l]) => (
                <option value={v} key={v}>
                  {l}
                </option>
              ))}
            </select>
            <label className="button primary">
              <Upload size={15} />
              导入文件
              <input
                type="file"
                hidden
                multiple
                aria-label="导入项目素材"
                disabled={busy || project?.busy}
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  if (files.length)
                    try {
                      await perform(
                        "files.import",
                        { role, files: await uploads(files) },
                        "资料已复制到项目",
                      );
                    } catch (e) {
                      setError((e as Error).message);
                    }
                }}
              />
            </label>
          </div>
        ) : null}
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <label className="resource-search">
        <Search size={16} />
        <input
          aria-label={id ? "搜索项目素材" : "搜索项目"}
          placeholder={id ? "搜索素材名称" : "搜索项目"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!id ? (
        <>
          <StatusTabs
            status={status}
            setStatus={setStatus}
            rows={productionProjects}
          />
          <div className="resource-grid">
            {productionProjects
              .filter(
                (p) =>
                  statusOf(p) === status &&
                  p.name.toLowerCase().includes(query.toLowerCase()),
              )
              .map((p) => (
                <article className="project-resource-card" key={p.id}>
                  <FolderOpen size={28} />
                  <h2>{p.name}</h2>
                  <p>
                    {states[p.state] || p.state} · {p.slots} 个图位
                  </p>
                  <button
                    onClick={() => {
                      setId(p.id);
                      setQuery("");
                      setStatus("active");
                    }}
                  >
                    管理素材
                  </button>
                </article>
              ))}
          </div>
          {!productionProjects.filter((p) => statusOf(p) === status)
            .length && (
            <div className="resource-empty">
              <FolderOpen size={30} />
              <h2>还没有项目素材</h2>
              <p>创建项目并上传产品与图需后，在这里管理原件和制作成果。</p>
            </div>
          )}
        </>
      ) : (
        <>
          <StatusTabs
            status={status}
            setStatus={(s) => {
              setStatus(s);
              setSelection([]);
            }}
            rows={rows}
          />
          <nav className="library-status">
            {[
              ["all", "全部素材"],
              ["adopted", "已采用作品"],
              ["original", "本地导入"],
              ["output", "制作结果"],
              ["working", "工作文档"],
            ].map(([v, l]) => (
              <button
                key={v}
                aria-pressed={filter === v}
                onClick={() => {
                  setFilter(v);
                  setSelection([]);
                }}
              >
                {l}
              </button>
            ))}
          </nav>
          <div className="resource-batch">
            <label className="check-row">
              <input
                type="checkbox"
                checked={
                  !!files.length && files.every((f) => selection.includes(f.id))
                }
                onChange={(e) =>
                  setSelection(e.target.checked ? files.map((f) => f.id) : [])
                }
              />
              选择当前素材
            </label>
            <button
              disabled={!selection.length || busy || status !== "active"}
              onClick={() => setCollect(true)}
            >
              <Star size={14} />
              收藏选中到资产库
            </button>
            <button
              disabled={!selection.length || busy}
              onClick={() => void exportFiles(selection)}
            >
              导出所选
            </button>
            <button
              disabled={!files.length || busy}
              onClick={() => void exportFiles(files.map((f) => f.id))}
            >
              导出当前结果
            </button>
          </div>
          <div className="resource-grid">
            {files.map((file) => (
              <article className="resource-card" key={file.id}>
                <div className="resource-card-top">
                  <input
                    type="checkbox"
                    aria-label={`选择素材 ${file.label || file.name}`}
                    checked={selection.includes(file.id)}
                    onChange={(e) =>
                      setSelection((ids) =>
                        e.target.checked
                          ? [...ids, file.id]
                          : ids.filter((v) => v !== file.id),
                      )
                    }
                  />
                  <span>{file.versions.length} 个版本</span>
                </div>
                <button
                  className="resource-card-open"
                  onClick={() => {
                    setPreview(file);
                    setLabel(file.label || file.name);
                  }}
                >
                  <FilePreview projectId={id} file={file} />
                  <h3>{file.label || file.name}</h3>
                </button>
                <footer>
                  <button
                    disabled={busy}
                    onClick={() => void exportFiles([file.id])}
                  >
                    导出原件
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        "file.metadata",
                        {
                          fileId: file.id,
                          status: status === "active" ? "archived" : "active",
                        },
                        status === "active" ? "素材已归档" : "素材已恢复",
                      )
                    }
                  >
                    {status === "active" ? "归档" : "恢复"}
                  </button>
                  {status !== "deleted" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void perform(
                          "file.metadata",
                          { fileId: file.id, status: "deleted" },
                          "素材已移到回收站，历史引用保留",
                        )
                      }
                    >
                      回收站
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </div>
          {!files.length && (
            <div className="resource-empty">
              <ImageIcon size={30} />
              <h2>当前没有素材</h2>
              <p>导入产品、图需或参考资料，制作结果也会保存在这里。</p>
            </div>
          )}
        </>
      )}
      {preview && (
        <Modal
          title={preview.label || preview.name}
          close={() => setPreview(null)}
        >
          <FilePreview projectId={id} file={preview} />
          <label>
            素材名称
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <p>
            {preview.mime} · {preview.versions.length} 个版本
          </p>
          <div className="actions">
            <button
              disabled={busy}
              onClick={() => void exportFiles([preview.id])}
            >
              导出原件
            </button>
            <button
              className="primary"
              disabled={busy || !label.trim()}
              onClick={async () => {
                if (
                  await perform(
                    "file.metadata",
                    { fileId: preview.id, label },
                    "名称已保存",
                  )
                )
                  setPreview(null);
              }}
            >
              保存名称
            </button>
          </div>
        </Modal>
      )}
      {collect && (
        <Modal title="收藏到公共资产库" close={() => setCollect(false)}>
          <label>
            分类
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </label>
          <label>
            资料文件夹
            <input value={folder} onChange={(e) => setFolder(e.target.value)} />
          </label>
          <label>
            标签
            <input value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          <p>{selection.length} 份素材按当前版本保存，项目原件保留。</p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                for (const file of rows.filter((f) => selection.includes(f.id)))
                  await act("library.save", {
                    projectId: id,
                    type: "assets",
                    name: file.label || file.name,
                    fileIds: [file.id],
                    category,
                    tags,
                    metadata: { folder },
                  });
                setCollect(false);
                setNotice("已收藏到公共资产库");
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            确认收藏
          </button>
        </Modal>
      )}
    </section>
  );
}
