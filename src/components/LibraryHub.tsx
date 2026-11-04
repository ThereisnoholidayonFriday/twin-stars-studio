import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  FolderOpen,
  ImagePlus,
  Images,
  Search,
  X,
} from "lucide-react";
import type { Asset, SharedAsset, StudioState } from "../types";
import {
  addSharedAssets,
  manageSharedAsset,
  reuseAsset,
} from "../assetLibrary";
import {
  isActiveItem,
  itemStatus,
  type ItemStatus,
  type LifecycleAction,
} from "../lifecycle";
import { projectModeNames, resolveProjectMode } from "../projectMode";
import { importImage } from "../utils";
import {
  LifecycleActions,
  LifecycleTabs,
  useConfirm,
} from "./LifecycleControls";
import "./LibraryHub.css";

export type LibrarySection = "projects" | "shared";
export default function LibraryHub({
  state,
  section,
  selectedProjectId,
  onSection,
  onProject,
  onUpdate,
  onNotify,
  children,
}: {
  state: StudioState;
  section: LibrarySection;
  selectedProjectId: string;
  onSection: (section: LibrarySection) => void;
  onProject: (id: string) => void;
  onUpdate: (change: (state: StudioState) => StudioState) => void;
  onNotify: (message: string) => void;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ItemStatus>("active");
  const [limit, setLimit] = useState(60);
  const [importing, setImporting] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<SharedAsset | null>(null);
  const [targetId, setTargetId] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useConfirm();
  const projects = state.projects.filter(isActiveItem);
  const shared = state.sharedAssets || [];
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(query.toLowerCase()),
  );
  const assets = shared.filter(
    (a) =>
      itemStatus(a) === status &&
      a.name.toLowerCase().includes(query.toLowerCase()),
  );
  useEffect(() => {
    setLimit(60);
  }, [query, status, section]);
  useEffect(() => {
    if (selectedAsset) dialog.current?.showModal();
    else dialog.current?.close();
  }, [selectedAsset]);
  const openAsset = (asset: SharedAsset) => {
    setTargetId(
      projects.some((p) => p.id === state.activeProjectId)
        ? state.activeProjectId
        : projects[0]?.id || "",
    );
    setSelectedAsset(asset);
  };
  const manage = async (asset: SharedAsset, action: LifecycleAction) => {
    if (
      action === "purge" &&
      !(await confirm({
        title: "彻底删除公共资产？",
        description: `“${asset.name}”将从资产库永久移除。已添加到项目的副本不受影响。`,
      }))
    )
      return;
    onUpdate((s) => manageSharedAsset(s, asset.id, action));
    onNotify(
      action === "restore"
        ? "资产已恢复。"
        : "资产库已更新，项目中的副本不受影响。",
    );
  };
  const upload = async (files: File[]) => {
    if (!files.length || importing) return;
    setImporting(true);
    const imported: Asset[] = [],
      errors: string[] = [];
    for (const file of files) {
      try {
        imported.push(await importImage(file));
      } catch (error) {
        errors.push(`${file.name}：${(error as Error).message}`);
      }
    }
    if (imported.length) onUpdate((s) => addSharedAssets(s, imported));
    onNotify(`已导入 ${imported.length} 张公共资产。${errors.join("；")}`);
    setImporting(false);
  };
  return (
    <div className="library-hub">
      <nav className="library-sections" aria-label="素材库分类">
        <button
          className={section === "projects" ? "active" : ""}
          onClick={() => {
            onSection("projects");
            onProject("");
            setQuery("");
          }}
        >
          <FolderOpen size={17} />
          项目素材<span>{projects.length} 个项目</span>
        </button>
        <button
          className={section === "shared" ? "active" : ""}
          onClick={() => {
            onSection("shared");
            setQuery("");
          }}
        >
          <Images size={17} />
          资产库<span>{shared.filter(isActiveItem).length} 张</span>
        </button>
      </nav>
      {section === "projects" && selectedProject ? (
        <>
          <div className="library-breadcrumb">
            <button className="button secondary" onClick={() => onProject("")}>
              <ArrowLeft size={15} />
              全部项目
            </button>
            <span>{selectedProject.name}</span>
          </div>
          {children}
        </>
      ) : (
        <div className="library-page">
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {section === "projects" ? "PROJECT MATERIALS" : "SHARED ASSETS"}
              </span>
              <h1>{section === "projects" ? "项目素材" : "资产库"}</h1>
              <p>
                {section === "projects"
                  ? "按项目整理素材、作品与本机文件。选择项目后查看和管理。"
                  : "收藏常用图片，在不同项目中复用。这里的资产独立保存在本机。"}
              </p>
            </div>
            {section === "shared" && (
              <label className="button primary">
                <ImagePlus size={16} />
                {importing ? "正在导入…" : "导入资产"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  disabled={importing}
                  onChange={(e) => {
                    void upload(Array.from(e.target.files || []));
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          <label className="library-search">
            <Search size={17} />
            <input
              aria-label={section === "projects" ? "搜索项目" : "搜索资产"}
              placeholder={
                section === "projects" ? "搜索项目名称" : "搜索资产名称"
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {section === "projects" ? (
            <>
              <div className="library-project-grid">
                {filteredProjects.map((p) => (
                  <button
                    key={p.id}
                    className="library-project-card"
                    onClick={() => onProject(p.id)}
                  >
                    <div className="library-project-cover">
                      {p.assets.find(isActiveItem)?.url ? (
                        <img
                          loading="lazy"
                          decoding="async"
                          src={p.assets.find(isActiveItem)!.url}
                          alt=""
                        />
                      ) : (
                        <FolderOpen size={36} />
                      )}
                    </div>
                    <strong>{p.name}</strong>
                    <small>{projectModeNames[resolveProjectMode(p)]}</small>
                    <span>
                      {p.assets.filter(isActiveItem).length} 张素材 ·{" "}
                      {p.documents.length} 份文件
                    </span>
                  </button>
                ))}
              </div>
              {!filteredProjects.length && (
                <div className="empty-state">
                  <FolderOpen size={32} />
                  <h3>{query ? "没有匹配的项目" : "还没有使用中的项目"}</h3>
                  <p>在工作空间创建项目；已归档或删除的项目可在那里恢复。</p>
                </div>
              )}
            </>
          ) : (
            <>
              <LifecycleTabs
                items={shared}
                value={status}
                onChange={setStatus}
              />
              <div className="asset-library-grid">
                {assets.slice(0, limit).map((a) => (
                  <article className="asset-library-card" key={a.id}>
                    <button
                      className="asset-library-image"
                      disabled={status !== "active"}
                      onClick={() => openAsset(a)}
                      aria-label={`查看资产 ${a.name}`}
                    >
                      <img
                        loading="lazy"
                        decoding="async"
                        src={a.url}
                        alt={a.name}
                      />
                    </button>
                    <div>
                      <h3 title={a.name}>{a.name}</h3>
                      <p>
                        {a.width} × {a.height}
                      </p>
                      <p
                        className="shared-asset-source"
                        title={a.sourceProjectName}
                      >
                        {a.sourceProjectName
                          ? `来自 ${a.sourceProjectName}`
                          : "直接导入"}
                      </p>
                      <div className="asset-actions">
                        <button
                          className="button secondary"
                          disabled={status !== "active"}
                          onClick={() => openAsset(a)}
                        >
                          添加到项目
                        </button>
                        <LifecycleActions
                          item={a}
                          name={`公共资产 ${a.name}`}
                          onAction={(action) => void manage(a, action)}
                        />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              {assets.length > limit && (
                <button
                  className="button secondary library-more"
                  onClick={() => setLimit((n) => n + 60)}
                >
                  加载更多（剩余 {assets.length - limit} 张）
                </button>
              )}
              {!assets.length && (
                <div className="empty-state">
                  <Images size={32} />
                  <h3>
                    {query
                      ? "没有匹配的资产"
                      : status === "active"
                        ? "收藏可以反复使用的图片"
                        : "此分类暂无资产"}
                  </h3>
                  <p>在项目素材中点击“收藏到资产库”，或直接导入图片。</p>
                </div>
              )}
            </>
          )}
        </div>
      )}
      <dialog
        className="asset-reuse-dialog"
        aria-labelledby="asset-reuse-title"
        ref={dialog}
        onCancel={() => setSelectedAsset(null)}
        onClose={() => setSelectedAsset(null)}
      >
        {selectedAsset && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!targetId) return;
              onUpdate((s) => reuseAsset(s, selectedAsset.id, targetId));
              onNotify("已添加到目标项目，可在该项目的素材中查看和使用。");
              setSelectedAsset(null);
            }}
          >
            <header>
              <h2 id="asset-reuse-title">添加到项目</h2>
              <button
                type="button"
                className="icon-button"
                title="关闭"
                onClick={() => setSelectedAsset(null)}
              >
                <X size={18} />
              </button>
            </header>
            <img src={selectedAsset.url} alt={selectedAsset.name} />
            <p>{selectedAsset.name}</p>
            <label className="field">
              目标项目
              <select
                aria-label="目标项目"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {projectModeNames[resolveProjectMode(p)]}
                  </option>
                ))}
              </select>
            </label>
            <p className="lifecycle-note">
              添加后成为独立副本，编辑或删除不会影响公共资产。
            </p>
            {!projects.length && <p>请先在工作空间创建或恢复一个项目。</p>}
            <button
              className="button primary"
              type="submit"
              disabled={!targetId}
            >
              确认添加
            </button>
          </form>
        )}
      </dialog>
    </div>
  );
}
