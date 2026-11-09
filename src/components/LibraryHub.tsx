import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Download,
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
  renameSharedAsset,
  saveSharedAssetVersion,
  updateAssetFolder,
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
import RenameProjectDialog from "./RenameProjectDialog";
import PromptLibrary from "./PromptLibrary";
import AssetOrganization from "./AssetOrganization";
import {
  assetCategoryId,
  assetFolderCategoryId,
  assetFolderPath,
  folderContains,
  matchesAssetCategory,
  matchesAssetQuery,
  assetQueryMatches,
} from "../assetOrganization";
import AssetExportStatus, { useAssetExport } from './AssetExportStatus';
import AssetFolderVersionDetails from './AssetFolderVersionDetails';
import { folderReference } from '../assetFolderVersions';
const ImageEditor = lazy(() => import("./ImageEditor"));

export type LibrarySection = "projects" | "shared" | "prompts";
export default function LibraryHub({
  state,
  section,
  selectedProjectId,
  onSection,
  onProject,
  onUpdate,
  onNotify,
  onRenameProject,
  onManageProject,
  onUseFolder,
  children,
}: {
  state: StudioState;
  section: LibrarySection;
  selectedProjectId: string;
  onSection: (section: LibrarySection) => void;
  onProject: (id: string) => void;
  onUpdate: (change: (state: StudioState) => StudioState) => void;
  onNotify: (message: string) => void;
  onRenameProject: (id: string) => void;
  onManageProject: (id: string, action: LifecycleAction) => void;
  onUseFolder?: (folderId: string) => void;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState<SharedAsset | null>(null);
  const [renaming, setRenaming] = useState<SharedAsset | null>(null);
  const [projectStatus, setProjectStatus] = useState<ItemStatus>("active");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ItemStatus>("active");
  const [limit, setLimit] = useState(60);
  const [importing, setImporting] = useState(false);
  const [folder, setFolder] = useState("");
  const [category, setCategory] = useState("");
  const [tag, setTag] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<SharedAsset | null>(null);
  const [targetId, setTargetId] = useState("");
  const [detailId, setDetailId] = useState('');
  const pageRef = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef<Record<string, number>>({});
  const scrollKey = `${section}:${selectedProjectId}:${detailId}`;
  const exportTask = useAssetExport(state, onNotify);
  const exporting = exportTask.exporting;
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useConfirm();
  const projects = state.projects.filter(isActiveItem);
  const shared = state.sharedAssets || [];
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const detail = shared.find(asset => asset.id === detailId);
  const filteredProjects = state.projects.filter(
    (p) =>
      itemStatus(p) === projectStatus &&
      p.name.toLowerCase().includes(query.toLowerCase()),
  );
  const assets = shared.filter(
    (a) =>
      itemStatus(a) === status &&
      (!folder ||
        (folder === "__none"
          ? !state.assetFolders?.some((f) => f.id === a.folderId)
          : folderContains(state, folder, a.folderId))) &&
      matchesAssetCategory(state, a, category) &&
      (!tag || (tag === "__none" ? !a.tags?.length : a.tags?.includes(tag))) &&
      matchesAssetQuery(state, a, query),
  );
  useEffect(() => {
    setLimit(60);
    setSelectedIds([]);
  }, [query, status, section, folder, category, tag]);
  useEffect(() => {
    if (selectedAsset) dialog.current?.showModal();
    else dialog.current?.close();
  }, [selectedAsset]);
  useLayoutEffect(() => { if (pageRef.current) pageRef.current.scrollTop = scrollPositions.current[scrollKey] || 0; }, [scrollKey]);
  const openAsset = (asset: SharedAsset) => {
    setTargetId(
      projects.some((p) => p.id === state.activeProjectId)
        ? state.activeProjectId
        : projects[0]?.id || "",
    );
    setSelectedAsset(asset);
  };
  const exportSelection = (items: SharedAsset[], archive = false) => exportTask.start(items, folder && folder !== '__none' ? assetFolderPath(state, folder).replace(/ \/ /g, '-') : 'Twin-Stars-资产', archive);
  const adoptFolderVersion = (id: string) => {
    try { updateAssetFolder(state, id, state.activeProjectId); onUpdate(current => updateAssetFolder(current, id, current.activeProjectId)); onNotify('已采用文件夹新版；旧快照、项目图片和画布引用保留。'); }
    catch (error) { onNotify((error as Error).message); }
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
    if (imported.length)
      onUpdate((s) =>
        addSharedAssets(
          s,
          imported.map((a) => ({
            ...a,
            folderId: s.assetFolders?.some((f) => f.id === folder)
              ? folder
              : undefined,
            categoryId:
              assetFolderCategoryId(s, folder) ||
              (s.assetCategories?.some((c) => c.id === category)
                ? category
                : undefined),
            tags: tag && tag !== "__none" ? [tag] : undefined,
          })),
        ),
      );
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
        <button
          className={section === "prompts" ? "active" : ""}
          onClick={() => onSection("prompts")}
        >
          <Search size={17} />
          提示词库<span>模板与收藏</span>
        </button>
      </nav>
      {section === "prompts" ? (
        <PromptLibrary state={state} onUpdate={onUpdate} onNotify={onNotify} />
      ) : section === "projects" && selectedProject ? (
        <>
          <div className="library-breadcrumb">
            <button className="button secondary" onClick={() => onProject("")}>
              <ArrowLeft size={15} />
              全部项目
            </button>
            <button
              className="library-project-name"
              title="双击重命名项目"
              onDoubleClick={() => onRenameProject(selectedProject.id)}
            >
              {selectedProject.name}
            </button>
            <LifecycleActions
              item={selectedProject}
              name={`项目 ${selectedProject.name}`}
              onRename={() => onRenameProject(selectedProject.id)}
              onAction={(action) => onManageProject(selectedProject.id, action)}
            />
          </div>
          {children}
        </>
      ) : section === 'shared' && detail ? (
        <div className="library-page asset-detail-page" ref={pageRef} onScroll={event => { scrollPositions.current[scrollKey] = event.currentTarget.scrollTop; }}>
          <button className="button secondary" onClick={() => setDetailId('')}><ArrowLeft size={15} />返回资产列表</button>
          <div className="asset-detail-layout"><img src={detail.url} alt={detail.name} /><div><h1>{detail.name}</h1><p>版本 {detail.version} · {detail.width} × {detail.height} · {itemStatus(detail) === 'active' ? '使用中' : itemStatus(detail) === 'archived' ? '已归档' : '回收站'}</p><p>{assetFolderPath(state, detail.folderId)} · {detail.tags?.join(' / ') || '无标签'}</p><p>来源：{detail.sourceProjectName || detail.folderSource?.folderName || '直接导入'}</p>{detail.folderSource && <p>{detail.folderSource.path} · 来源版本 {detail.folderSource.version}</p>}<h3>项目引用</h3><ul>{state.projects.filter(project => project.assets.some(asset => asset.sharedAssetId === detail.id) || project.assetFolderReferences?.some(ref => ref.members.some(member => member.sharedAssetId === detail.id))).map(project => <li key={project.id}>{project.name} · {project.assets.filter(asset => asset.sharedAssetId === detail.id).length} 份独立副本</li>)}</ul><div className="asset-actions"><button className="button secondary" disabled={exporting || !!detail.deletedAt} onClick={() => void exportSelection([detail])}>导出原文件</button><button className="button secondary" disabled={!isActiveItem(detail)} onClick={() => setEditing(detail)}>编辑图片</button><button className="button primary" disabled={!isActiveItem(detail)} onClick={() => openAsset(detail)}>添加到项目</button></div><p className="lifecycle-note">项目内编辑与移除不会覆盖此原件；历史文件夹版本继续使用已保存的项目副本。</p></div></div>
          <AssetExportStatus task={exportTask} />
        </div>
      ) : (
        <div className="library-page" ref={pageRef} onScroll={event => { scrollPositions.current[scrollKey] = event.currentTarget.scrollTop; }}>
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
                section === "projects"
                  ? "搜索项目名称"
                  : "搜索资产、分类、文件夹或标签"
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {section === "projects" ? (
            <>
              <LifecycleTabs
                items={state.projects}
                value={projectStatus}
                onChange={setProjectStatus}
              />
              <div className="library-project-grid">
                {filteredProjects.map((p) => (
                  <article key={p.id} className="library-project-card">
                    <button
                      className="library-project-cover"
                      disabled={!isActiveItem(p)}
                      aria-label={`打开项目素材 ${p.name}`}
                      onClick={() => onProject(p.id)}
                    >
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
                    </button>
                    <div className="library-project-name-row">
                      <button
                        className="library-project-name"
                        disabled={projectStatus === "deleted"}
                        title="双击重命名项目"
                        onDoubleClick={() => onRenameProject(p.id)}
                      >
                        {p.name}
                      </button>
                      <LifecycleActions
                        item={p}
                        name={`项目 ${p.name}`}
                        onRename={() => onRenameProject(p.id)}
                        onAction={(action) => onManageProject(p.id, action)}
                      />
                    </div>
                    <small>{projectModeNames[resolveProjectMode(p)]}</small>
                    <span>
                      {p.assets.filter(isActiveItem).length} 张素材 ·{" "}
                      {p.documents.length} 份文件
                    </span>
                    {isActiveItem(p) && (
                      <button
                        className="button secondary library-open-project"
                        onClick={() => onProject(p.id)}
                      >
                        管理素材
                      </button>
                    )}
                  </article>
                ))}
              </div>
              {!filteredProjects.length && (
                <div className="empty-state">
                  <FolderOpen size={32} />
                  <h3>{query ? "没有匹配的项目" : "还没有使用中的项目"}</h3>
                  <p>可切换使用中、已归档与回收站，查看或恢复项目。</p>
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
              <AssetOrganization
                state={state}
                folder={folder}
                category={category}
                tag={tag}
                onTag={setTag}
                onFolder={(id) => {
                  setFolder(id);
                  setTag("");
                }}
                onCategory={setCategory}
                selected={selectedIds.filter((id) =>
                  assets.some((a) => a.id === id && !a.deletedAt),
                )}
                onClear={() => setSelectedIds([])}
                onUpdate={onUpdate}
                onNotify={onNotify}
              />
              {status === "active" &&
                state.assetFolders?.some((f) => f.id === folder) && (
                  <div className="asset-folder-use">
                    <span>
                      <FolderOpen size={15} />
                      {assetFolderPath(state, folder)}
                    </span>
                    {onUseFolder && <button
                      className="button primary"
                      disabled={
                        !state.projects.some(project => project.id === state.activeProjectId && !!folderReference(project, folder)?.members.length) && !shared.some(
                          (a) =>
                            isActiveItem(a) &&
                            folderContains(state, folder, a.folderId),
                        )
                      }
                      onClick={() => onUseFolder(folder)}
                    >
                      关联并调用到当前项目
                    </button>}
                    <button className="button secondary" disabled={exporting || !shared.some(asset => isActiveItem(asset) && folderContains(state, folder, asset.folderId))} onClick={() => void exportSelection(shared.filter(asset => isActiveItem(asset) && folderContains(state, folder, asset.folderId)), true)}>导出整个文件夹</button>
                    <AssetFolderVersionDetails state={state} projectId={state.activeProjectId} folderId={folder} onUpdateVersion={adoptFolderVersion} />
                  </div>
                )}
              {status !== "deleted" && assets.length > 0 && (
                <div className="asset-library-batch-bar">
                  <label className="asset-select-all">
                    <input
                      type="checkbox"
                      checked={assets.every((a) => selectedIds.includes(a.id))}
                      onChange={(e) =>
                        setSelectedIds(
                          e.target.checked ? assets.map((a) => a.id) : [],
                        )
                      }
                    />
                    选择当前筛选结果（{assets.length} 张）
                  </label>
                  <button
                    className="button secondary"
                    disabled={exporting || !selectedIds.length}
                    onClick={() =>
                      void exportSelection(
                        assets.filter((a) => selectedIds.includes(a.id)),
                      )
                    }
                  >
                    <Download size={15} />
                    {exporting
                      ? "正在导出…"
                      : `导出所选${selectedIds.length ? `（${selectedIds.length}）` : ""}`}
                  </button>
                  <button
                    className="button secondary"
                    disabled={exporting}
                    onClick={() => void exportSelection(assets)}
                  >
                    <Download size={15} />
                    导出当前结果
                  </button>
                </div>
              )}
              <AssetExportStatus task={exportTask} />
              <div className="asset-library-grid">
                {assets.slice(0, limit).map((a) => (
                  <article className="asset-library-card" key={a.id}>
                    {status !== "deleted" && (
                      <label className="asset-library-select">
                        <input
                          aria-label={`选择资产 ${a.name}`}
                          type="checkbox"
                          checked={selectedIds.includes(a.id)}
                          onChange={(e) =>
                            setSelectedIds((ids) =>
                              e.target.checked
                                ? [...ids, a.id]
                                : ids.filter((id) => id !== a.id),
                            )
                          }
                        />
                      </label>
                    )}
                    <button
                      className="asset-library-image"
                      onClick={() => setDetailId(a.id)}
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
                      <h3
                        title="双击重命名资产"
                        onDoubleClick={() => {
                          if (status !== "deleted") setRenaming(a);
                        }}
                      >
                        {a.name}
                      </h3>
                      <p
                        className="asset-library-location"
                        title={assetFolderPath(state, a.folderId)}
                      >
                        {state.assetCategories?.find(
                          (c) => c.id === assetCategoryId(state, a),
                        )?.name || "未分类"}{" "}
                        / {assetFolderPath(state, a.folderId)}
                      </p>
                      {!!a.tags?.length && (
                        <div className="asset-card-tags">
                          {a.tags.map((value) => (
                            <button key={value} onClick={() => setTag(value)}>
                              # {value}
                            </button>
                          ))}
                        </div>
                      )}
                      <p>
                        {a.width} × {a.height} · v{a.version}
                      </p>
                      {assetQueryMatches(state, a, query).map(reason => <p className="asset-search-reason" key={reason}>命中{reason}</p>)}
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
                          disabled={exporting || status === "deleted"}
                          onClick={() => void exportSelection([a])}
                        >
                          <Download size={14} />
                          导出
                        </button>
                        <button
                          className="button secondary"
                          disabled={status !== "active"}
                          onClick={() => setEditing(a)}
                        >
                          编辑图片
                        </button>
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
                          onRename={() => setRenaming(a)}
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
      {renaming && (
        <RenameProjectDialog
          subject="资产"
          name={renaming.name}
          onClose={() => setRenaming(null)}
          onSave={(name) => {
            onUpdate((s) => renameSharedAsset(s, renaming.id, name));
            setRenaming(null);
            onNotify("资产已重命名。");
          }}
        />
      )}
      {editing && (
        <Suspense fallback={<div role="status">正在打开图片编辑器…</div>}>
          <ImageEditor
            key={editing.id}
            asset={editing}
            destination="shared"
            models={state.models}
            preferredModelId={
              state.projects.find((p) => p.id === state.activeProjectId)
                ?.generationModelId
            }
            onClose={() => setEditing(null)}
            onNotify={onNotify}
            onSave={(asset) => {
              onUpdate((s) => saveSharedAssetVersion(s, editing.id, asset));
              setEditing(null);
              onNotify("已保存到资产库的新版本，原图和项目副本保留。");
            }}
          />
        </Suspense>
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
