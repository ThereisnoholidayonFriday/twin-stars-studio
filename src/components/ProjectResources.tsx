import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { FolderOpen, Plus, RefreshCw, X } from "lucide-react";
import type { Project } from "../types";
import type { LinkedFolder } from "../folderAgent";
import { linkedFolderPatch, projectFolders, type ResourceSource } from "../projectResources";
import { importProjectFolders, folderImportSummary, importedFolderCounts, type FolderImportReport } from '../projectFolderImport';
import "./ProjectResources.css";
type Props = { project: Project; onChange: (patch: Partial<Project>) => void };
type Status = {
  state?: string;
  paused?: boolean;
  total?: number;
  failed?: number;
  processed?: number;
  error?: string;
  updatedAt?: string;
  semantic?: {
    state?: string;
    paused?: boolean;
    processed?: number;
    total?: number;
    limited?: boolean;
    error?: string;
  };
};
type Hit = {
  folderId: string;
  path: string;
  version: string;
  snippet?: string;
  offset?: number;
  page?: number;
  location?: string;
  imageIndex?: number;
  ocr?: boolean;
  kind?: string;
  stale?: boolean;
  error?: string;
  warnings?: string[];
};
export function ResourceSources({
  project,
  sources,
}: {
  project: Project;
  sources?: ResourceSource[];
}) {
  const [source, setSource] = useState<ResourceSource>();
  const allowed = projectFolders(project);
  if (!sources?.length) return null;
  return (
    <>
      <details className="resource-sources">
        <summary>已读取资料 · {sources.length}</summary>
        {sources.map((s, i) => (
          <button
            key={i}
            disabled={!allowed.some((f) => f.id === s.folderId)}
            onClick={() => setSource(s)}
          >
            {s.folderName} / {s.path}
            {s.location
              ? ` · ${s.location}`
              : s.imageIndex !== undefined
                ? ` · 图片 ${s.imageIndex + 1}`
                : ` · 正文 ${s.offset || 0}`}
            <small>
              {!allowed.some((f) => f.id === s.folderId)
                ? "已解除关联"
                : "查看来源"}
            </small>
          </button>
        ))}
      </details>
      {source && (
        <ResourcePreview
          project={project}
          source={source}
          onClose={() => setSource(undefined)}
        />
      )}
    </>
  );
}
function ResourceThumbnail({
  project,
  source,
  index,
  name,
  onOpen,
}: {
  project: Project;
  source: ResourceSource;
  index: number;
  name: string;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null),
    [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      void window.studioDesktop?.folder
        ?.tool(
          source.folderId,
          {
            tool: "open_image",
            path: source.path,
            imageIndex: index,
            thumbnail: true,
            ocr: false,
          },
          project.id,
        )
        .then((r) => {
          if (active && r.ok && typeof r.image === "string") setUrl(r.image);
        })
        .catch(() => {});
    });
    if (ref.current) observer.observe(ref.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [source.folderId, source.path, index, project.id]);
  return (
    <button ref={ref} onClick={onOpen} title={name}>
      {url ? <img src={url} alt={name} /> : <span>图片 {index + 1}</span>}
      <small>
        图 {index + 1} · {name.split("（")[1]?.replace("）", "") || "查看原图"}
      </small>
    </button>
  );
}
function ResourcePreview({
  project,
  source,
  onClose,
}: {
  project: Project;
  source: ResourceSource;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef(0);
  const [data, setData] = useState<Record<string, unknown>>({}),
    [catalog, setCatalog] = useState<Record<string, unknown>>({}),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [pageInput, setPageInput] = useState(String(source.page || 1));
  const pdf = /\.pdf$/i.test(source.path);
  const load = async (options: Record<string, unknown> = {}) => {
    const token = ++request.current;
    setLoading(true);
    setError("");
    try {
      if (!projectFolders(project).some((f) => f.id === source.folderId))
        throw new Error("目录已解除关联。");
      const result = await window.studioDesktop?.folder?.tool(
        source.folderId,
        { tool: "read_file", path: source.path, ...options },
        project.id,
      );
      if (!result?.ok) throw new Error(result?.error || "本机读取工具不可用。");
      if (token !== request.current) return;
      setData(result);
      if (Array.isArray(result.images)) setCatalog(result);
      if (typeof result.page === "number") setPageInput(String(result.page));
    } catch (e) {
      if (token === request.current)
        setError(e instanceof Error ? e.message : "读取失败");
    } finally {
      if (token === request.current) setLoading(false);
    }
  };
  useEffect(() => {
    dialog.current?.showModal();
    void load({
      offset: pdf ? 0 : source.offset || 0,
      page: source.page,
      imageIndex: source.imageIndex,
      ...(source.imageIndex !== undefined ? { tool: "open_image" } : {}),
    });
    return () => {
      request.current++;
    };
  }, []);
  const page = Number(data.page || source.page || 1),
    count = Number(data.pageCount || 0);
  const images = Array.isArray(catalog.images)
    ? (catalog.images as { index: number; name: string; location?: string }[])
    : [];
  const [galleryPage, setGalleryPage] = useState(0);
  return createPortal(
    <dialog
      ref={dialog}
      className="resource-dialog resource-preview"
      aria-label="资料预览"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <div>
          <h2>{source.path}</h2>
          <p>{source.folderName} · 只读预览</p>
        </div>
        <button aria-label="关闭资料预览" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <section aria-busy={loading}>
        <div className="resource-actions resource-reader-toolbar">
          {pdf && (
            <>
              <button
                disabled={loading || page <= 1}
                onClick={() => void load({ page: page - 1 })}
              >
                上一页
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void load({ page: Number(pageInput) });
                }}
              >
                <label>
                  页码{" "}
                  <input
                    aria-label="PDF 页码"
                    type="number"
                    min={1}
                    max={count || undefined}
                    value={pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                  />
                </label>
                <span> / {count || "—"}</span>
                <button disabled={loading}>跳转</button>
              </form>
              <button
                disabled={loading || page >= count}
                onClick={() => void load({ page: page + 1 })}
              >
                下一页
              </button>
              <button
                disabled={loading}
                onClick={() =>
                  void load({
                    page,
                    tool:
                      typeof data.image === "string"
                        ? "read_file"
                        : "open_image",
                  })
                }
              >
                {typeof data.image === "string" ? "读取文字" : "查看原页"}
              </button>
              <button
                disabled={loading}
                onClick={() => void load({ page, ocr: true })}
              >
                识别本页文字
              </button>
            </>
          )}
          {!pdf && typeof data.image === "string" && (
            <>
              <button disabled={loading} onClick={() => void load()}>
                返回正文与图片
              </button>
              <button
                disabled={loading}
                onClick={() =>
                  void load({ imageIndex: data.imageIndex, ocr: true })
                }
              >
                识别图片文字
              </button>
            </>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">正在读取与识别，内容较多时请稍候…</p>}
        {!!data.version && source.version !== data.version && (
          <p className="resource-warning">
            文件已更新。下方显示最新内容，原回答使用的是旧版本。
          </p>
        )}
        {typeof data.location === "string" && (
          <p className="resource-location">
            {data.location}
            {data.ocr === true ? " · GLM OCR" : ""}
            {data.cached === true ? " · 已缓存" : ""}
            {typeof data.confidence === "number"
              ? " · 识别置信度 " + Math.round(data.confidence) + "%"
              : ""}
          </p>
        )}
        {Array.isArray(data.warnings) &&
          data.warnings.map((w, i) => (
            <p className="resource-warning" key={i}>
              {String(w)}
            </p>
          ))}
        {!pdf && Array.isArray(data.locations) && data.locations.length > 0 && (
          <details className="resource-locations">
            <summary>本段位置 · {data.locations.length}</summary>
            <div className="resource-actions">
              {(data.locations as { offset: number; label: string }[]).map(
                (l, i) => (
                  <button
                    key={i}
                    disabled={loading}
                    onClick={() => void load({ offset: l.offset })}
                  >
                    {l.label}
                  </button>
                ),
              )}
            </div>
          </details>
        )}
        {typeof data.text === "string" && (
          <pre>{data.text || "当前未提取到文字，可查看图片或原页。"}</pre>
        )}
        {typeof data.image === "string" && (
          <img
            className="resource-original"
            src={data.image}
            alt={source.path}
          />
        )}
        <div className="resource-actions">
          {typeof data.offset === "number" && data.offset > 0 && (
            <button
              disabled={loading}
              onClick={() =>
                void load({
                  offset: Math.max(0, Number(data.offset) - 12000),
                  ...(pdf ? { page } : {}),
                  ...(data.ocr === true
                    ? { ocr: true, imageIndex: data.imageIndex }
                    : {}),
                })
              }
            >
              上一段正文
            </button>
          )}
          {typeof data.nextOffset === "number" && (
            <button
              disabled={loading}
              onClick={() =>
                void load({
                  offset: data.nextOffset,
                  ...(pdf ? { page } : {}),
                  ...(data.ocr === true
                    ? { ocr: true, imageIndex: data.imageIndex }
                    : {}),
                })
              }
            >
              继续读取正文
            </button>
          )}
        </div>
        {!pdf && images.length > 0 && (
          <>
            <h3>文档图片 · {Number(catalog.imageCount) || images.length}</h3>
            <div className="resource-image-grid">
              {images.slice(galleryPage, galleryPage + 8).map((image) => (
                <ResourceThumbnail
                  key={image.index}
                  project={project}
                  source={source}
                  index={image.index}
                  name={image.name}
                  onOpen={() =>
                    void load({ tool: "open_image", imageIndex: image.index })
                  }
                />
              ))}
            </div>
            <div className="resource-actions">
              <button
                disabled={
                  loading || (galleryPage === 0 && !catalog.imageOffset)
                }
                onClick={() => {
                  if (galleryPage > 0) setGalleryPage(galleryPage - 8);
                  else {
                    setGalleryPage(32);
                    void load({
                      imageOffset: Math.max(
                        0,
                        Number(catalog.imageOffset) - 40,
                      ),
                    });
                  }
                }}
              >
                上一组图片
              </button>
              <button
                disabled={
                  loading ||
                  (galleryPage + 8 >= images.length &&
                    typeof catalog.nextImageOffset !== "number")
                }
                onClick={() => {
                  if (galleryPage + 8 < images.length)
                    setGalleryPage(galleryPage + 8);
                  else {
                    setGalleryPage(0);
                    void load({ imageOffset: catalog.nextImageOffset });
                  }
                }}
              >
                下一组图片
              </button>
            </div>
          </>
        )}
      </section>
    </dialog>,
    document.body,
  );
}
export default function ProjectResourcesButton({ project, onChange, openMaterials = false }: Props & { openMaterials?: boolean }) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState("");
  const folders = projectFolders(project),
    key = folders.map((f) => f.id).join("|");
  useEffect(() => {
    let active = true;
    void (async () => {
      const bridge = window.studioDesktop?.folder;
      if (!bridge?.manage) return;
      const upgraded: LinkedFolder[] = [];
      let changed = false;
      for (const folder of folders) {
        let next = folder;
        if (!folder.scope) {
          const r = await bridge.manage(folder.id, {
            action: "claim",
            scope: project.id,
          });
          if (r.ok && r.folder) {
            next = { ...r.folder, category: folder.category };
            changed = true;
          }
        }
        upgraded.push(next);
        await bridge.manage(next.id, { action: "status", scope: project.id });
      }
      if (active && changed)
        onChange({
          linkedFolders: upgraded,
          linkedFolder: undefined,
          folderMemories: undefined,
        });
    })().catch((e) => {
      if (active) setError(String(e));
    });
    return () => {
      active = false;
    };
  }, [project.id, key]);
  return (
    <>
      <button
        className="project-resources-button"
        onClick={() => openMaterials ? (window.dispatchEvent(new CustomEvent('studio:coordinator-close', { detail: project.id })), window.dispatchEvent(new CustomEvent('studio:project-materials-open', { detail: { projectId: project.id } }))) : setOpen(true)}
        title={error || "关联项目目录，搜索正文和查看来源"}
      >
        <FolderOpen size={14} />
        {openMaterials ? "项目素材" : "关联文件夹"}{folders.length ? ` · ${folders.length}` : ""}
      </button>
      {open && (
        <ResourceLibrary
          project={project}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
export function ResourceLibrary({
  project,
  onChange,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    alive = useRef(true),
    request = useRef(0),
    projectRef = useRef(project);
  projectRef.current = project;
  const folders = projectFolders(project),
    [statuses, setStatuses] = useState<Record<string, Status>>({}),
    [query, setQuery] = useState(""),
    [mode, setMode] = useState("semantic"),
    [searchNote, setSearchNote] = useState(""),
    [kind, setKind] = useState("all"),
    [hits, setHits] = useState<Hit[]>([]),
    [cursors, setCursors] = useState<Record<string, number | null>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<ResourceSource>();
  const key = folders.map((f) => f.id).join("|");
  const [extracting, setExtracting] = useState(false), [extractionProgress, setExtractionProgress] = useState('');
  const [extractionReport, setExtractionReport] = useState<FolderImportReport>();
  async function extract(folderId?: string) {
    if (extracting || busy) return;
    setExtracting(true); setBusy(true); setError(''); setExtractionReport(undefined);
    try {
      const result = await importProjectFolders(() => projectRef.current, patch => { projectRef.current = { ...projectRef.current, ...patch }; onChange(patch); }, message => { if (alive.current) setExtractionProgress(message); }, folderId ? [folderId] : undefined);
      if (alive.current) { setExtractionReport(result.report); setExtractionProgress(folderImportSummary(result.report)); }
    } catch (error) { fail(error); }
    finally { if (alive.current) { setExtracting(false); setBusy(false); } }
  }
  const fail = (e: unknown) => {
    if (alive.current) setError(e instanceof Error ? e.message : String(e));
  };
  useEffect(() => {
    alive.current = true;
    dialog.current?.showModal();
    return () => {
      alive.current = false;
      request.current++;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const next: Record<string, Status> = {};
      for (const f of folders) {
        const r = await window.studioDesktop?.folder?.manage?.(f.id, {
          action: "status",
          scope: project.id,
        });
        next[f.id] = r?.ok
          ? r
          : { state: "error", error: r?.error || "请更新桌面版本" };
      }
      if (active) setStatuses(next);
    };
    void refresh().catch(fail);
    const timer = setInterval(() => void refresh().catch(fail), 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [project.id, key]);
  useEffect(() => {
    request.current++;
    setHits([]);
    setCursors({});
    setBusy(false);
  }, [key]);
  async function add() {
    setBusy(true);
    setError("");
    try {
      const result = await window.studioDesktop?.folder?.choose(
        undefined,
        project.id,
      );
      if (!result) throw new Error("请在桌面安装版中关联项目目录。");
      if (!result.ok) {
        if (!result.cancelled) throw new Error(result.error);
        return;
      }
      if (result.folder && alive.current) {
        onChange(linkedFolderPatch(projectRef.current, result.folder));
      }
    } catch (e) {
      fail(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function manage(folder: LinkedFolder, action: string) {
    setBusy(true);
    setError("");
    try {
      const r = await window.studioDesktop?.folder?.manage?.(folder.id, {
        action,
        scope: project.id,
      });
      if (!r?.ok) throw new Error(r?.error || "管理工具不可用");
      if (alive.current) {
        if (action === "revoke")
          onChange({
            linkedFolders: projectFolders(projectRef.current).filter(
              (f) => f.id !== folder.id,
            ),
            linkedFolder: undefined,
            folderMemories: undefined,
          });
        else setStatuses((v) => ({ ...v, [folder.id]: r }));
      }
    } catch (e) {
      fail(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function search(more = false) {
    const token = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result: Hit[] = [],
        next: Record<string, number | null> = {};
      const notices: string[] = [];
      for (const f of folders) {
        if (more && cursors[f.id] == null) {
          next[f.id] = null;
          continue;
        }
        const r = await window.studioDesktop?.folder?.tool(
          f.id,
          {
            tool: query.trim()
              ? mode === "semantic"
                ? "search_semantic"
                : "search_content"
              : "browse_files",
            query: query.trim(),
            kind,
            offset: more ? cursors[f.id] || 0 : 0,
          },
          project.id,
        );
        if (!r?.ok) throw new Error(r?.error || "搜索失败");
        if (r.mode === "keyword-fallback")
          notices.push(`${f.name}：暂用关键词结果，语义索引就绪后请重新搜索。`);
        if (r.mode === "hybrid-partial")
          notices.push(`${f.name}：语义检索仅覆盖已完成部分。`);
        if (r.index && alive.current && token === request.current)
          setStatuses((v) => ({ ...v, [f.id]: r.index as Status }));
        if (Array.isArray(r.matches))
          result.push(...r.matches.map((h) => ({ ...h, folderId: f.id })));
        next[f.id] = typeof r.nextOffset === "number" ? r.nextOffset : null;
      }
      if (alive.current && token === request.current) {
        setHits((v) => (more ? [...v, ...result] : result));
        setCursors(next);
        setSearchNote(notices.join(" "));
      }
    } catch (e) {
      fail(e);
    } finally {
      if (alive.current && token === request.current) setBusy(false);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="resource-dialog"
      aria-label="项目资料"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <div>
          <h2>管理来源文件夹</h2>
          <p>管理当前项目的来源目录与读取状态。浏览、引用已导入内容请打开“项目素材”；跨项目复用请收藏到“公共资产库”。用于分析的内容会发送给当前项目成员的 API。</p>
        </div>
        <button aria-label="关闭项目资料" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <section>
        <div className="resource-actions">
          <button
            className="resource-primary"
            disabled={busy}
            onClick={() => void add()}
          >
            <Plus size={16} />
            关联文件夹
          </button>
          <span>仅在授权目录内读取</span>
          {!!folders.length && <button disabled={busy || extracting} onClick={() => void extract()}>提取全部资料到项目</button>}
        </div>
        {extractionProgress && <p role="status">{extractionProgress}</p>}
        {!!extractionReport?.warnings.length && <details className="resource-warning"><summary>提取提示 · {extractionReport.warnings.length}</summary>{extractionReport.warnings.map((message, index) => <p key={index}>{message}</p>)}</details>}
        {!folders.length && (
          <p className="resource-empty">
            添加产品资料、品牌规范或参考素材所在目录，无需逐个上传文件。
          </p>
        )}
        {folders.map((f) => {
          const s = statuses[f.id] || {};
          const imported = importedFolderCounts(project, f.id);
          return (
            <article className="resource-folder" key={f.id}>
              <div>
                <strong>
                  <FolderOpen size={16} />
                  {f.name}
                </strong>
                <small title={f.path}>{f.path}</small>
                <p>已提取到项目 · {imported.documents} 份资料 · {imported.images} 张图片</p>
                <p role="status">
                  {s.state === "indexing"
                    ? `正在同步 · 已扫描 ${s.processed || 0} 个文件`
                    : s.paused
                      ? "已暂停自动同步"
                      : `已索引 ${s.total || 0} 个文件 · ${s.failed || 0} 个解析提示`}
                </p>
                {s.error && <p className="resource-warning">{s.error}</p>}
                {s.semantic && (
                  <p role="status">
                    语义索引 ·{" "}
                    {s.semantic.state === "building"
                      ? "正在建立"
                      : s.semantic.paused
                        ? "已暂停"
                        : s.semantic.state === "ready"
                          ? "已就绪"
                          : s.semantic.state === "error"
                            ? "暂不可用"
                            : "尚未建立"}{" "}
                    · {s.semantic.processed || 0}/{s.semantic.total || 0} 段
                    {s.semantic.limited ? " · 仅覆盖前 12000 段" : ""}
                  </p>
                )}
                {s.semantic?.error && (
                  <p className="resource-warning">{s.semantic.error}</p>
                )}
              </div>
              <div className="resource-folder-controls">
                <button disabled={busy || extracting} onClick={() => void extract(f.id)}>提取到项目</button>
                <select
                  aria-label={`${f.name} 资料分类`}
                  value={f.category || "产品资料"}
                  onChange={(e) =>
                    onChange({
                      linkedFolders: folders.map((item) =>
                        item.id === f.id
                          ? { ...item, category: e.target.value }
                          : item,
                      ),
                      linkedFolder: undefined,
                    })
                  }
                >
                  {[
                    "产品资料",
                    "品牌规范",
                    "设计需求",
                    "参考素材",
                    "其他资料",
                  ].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <button
                  disabled={busy || s.state === "indexing"}
                  onClick={() => void manage(f, "sync")}
                >
                  <RefreshCw size={13} />
                  同步
                </button>
                <button
                  disabled={busy}
                  onClick={() => void manage(f, s.paused ? "resume" : "pause")}
                >
                  {s.paused ? "恢复同步" : "暂停同步"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => void manage(f, "revoke")}
                >
                  解除关联
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void manage(
                      f,
                      s.semantic?.state === "building"
                        ? "semantic_pause"
                        : "semantic_start",
                    )
                  }
                >
                  {s.semantic?.state === "building"
                    ? "暂停语义索引"
                    : s.semantic?.paused
                      ? "继续语义索引"
                      : "更新语义索引"}
                </button>
              </div>
            </article>
          );
        })}
        <form
          className="resource-search"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input
            aria-label="搜索项目资料正文"
            placeholder={
              mode === "semantic"
                ? "描述想查找的内容，也可输入型号或关键词…"
                : "搜索文件名、正文或表格内容…"
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursors({});
            }}
          />
          <select
            aria-label="搜索方式"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setCursors({});
            }}
          >
            <option value="semantic">智能搜索</option>
            <option value="keyword">精确关键词</option>
          </select>
          <select
            aria-label="资料类型"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setCursors({});
            }}
          >
            <option value="all">全部</option>
            <option value="document">文档</option>
            <option value="image">图片</option>
          </select>
          <button disabled={busy || !folders.length}>搜索</button>
        </form>
        {searchNote && (
          <p role="status" className="resource-warning">
            {searchNote}
          </p>
        )}
        <p className="resource-location">
          语义索引在本机运行。命中片段只是相关线索，关键内容请打开来源核对。
        </p>
        {error && (
          <p role="alert" className="resource-warning">
            {error}
          </p>
        )}
        {busy && <p role="status">正在处理资料…</p>}
        <div className="resource-results">
          {hits.map((h, i) => (
            <button
              key={`${h.folderId}:${h.path}:${i}`}
              onClick={() => {
                const f = folders.find((f) => f.id === h.folderId);
                if (f)
                  setPreview({
                    folderId: f.id,
                    folderName: f.name,
                    path: h.path,
                    version: h.version,
                    offset: h.page ? 0 : h.offset,
                    page: h.page,
                    location: h.location,
                    imageIndex: h.imageIndex,
                    ocr: h.ocr,
                    readAt: new Date().toISOString(),
                  });
              }}
            >
              <strong>{h.path}</strong>
              <small>
                {folders.find((f) => f.id === h.folderId)?.name}
                {h.location ? ` · ${h.location}` : ""}
                {h.stale ? " · 已变化，请重新读取" : ""}
              </small>
              <p>{h.error || h.snippet || "查看文件内容与图片"}</p>
              {h.warnings?.map((w) => (
                <small key={w}>{w}</small>
              ))}
            </button>
          ))}
        </div>
        {Object.values(cursors).some((v) => v !== null) && (
          <button disabled={busy} onClick={() => void search(true)}>
            加载更多结果
          </button>
        )}
        <p className="resource-footnote">
          目前支持
          PDF、TXT、Markdown、CSV、JSON、YAML、Word（DOCX）、Excel（XLSX）、PPT（PPTX）及图片。读取 PDF 页面或查看图片时默认通过
          GLM OCR 识别文字；正文和单元格保留原始内容。识别时会将对应图片或页面发送至智谱，识别后的内容可搜索。
        </p>
      </section>
      {preview && (
        <ResourcePreview
          project={project}
          source={preview}
          onClose={() => setPreview(undefined)}
        />
      )}
    </dialog>,
    document.body,
  );
}
