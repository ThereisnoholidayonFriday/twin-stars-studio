import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FolderOpen, Link2, Search, X } from "lucide-react";
import type { StudioState } from "../types";
import {
  assetFolderCategoryId,
  assetFolderPath,
  folderContains,
  matchesAssetQuery,
} from "../assetOrganization";
import { isActiveItem } from "../lifecycle";
import "./AssetFolderPicker.css";

export default function AssetFolderPicker({
  state,
  projectId,
  onUse,
  onUnlink,
  onClose,
}: {
  state: StudioState;
  projectId: string;
  onUse: (folderId: string) => void;
  onUnlink?: (folderId: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const project = state.projects.find((p) => p.id === projectId);
  const assets = (state.sharedAssets || []).filter(isActiveItem);
  const folders = (state.assetFolders || [])
    .map((folder) => ({
      folder,
      assets: assets.filter((a) =>
        folderContains(state, folder.id, a.folderId),
      ),
      category:
        state.assetCategories?.find(
          (c) => c.id === assetFolderCategoryId(state, folder.id),
        )?.name || "未分类",
    }))
    .filter(
      ({ folder, assets, category }) =>
        !query.trim() ||
        `${category} ${assetFolderPath(state, folder.id)}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()) ||
        assets.some((a) => matchesAssetQuery(state, a, query)),
    );
  return (
    <dialog
      ref={dialog}
      className="asset-folder-picker"
      aria-labelledby="folder-picker-title"
      onCancel={onClose}
    >
      <header>
        <button className="button secondary" onClick={onClose}>
          <ArrowLeft size={15} />
          返回项目
        </button>
        <button
          className="icon-button"
          aria-label="关闭资产文件夹"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>
      <h2 id="folder-picker-title">调用资产文件夹</h2>
      <p>
        将整个文件夹及子文件夹的图片加入当前项目，后续可再次调用以补充新增资产。
      </p>
      <label className="folder-picker-search">
        <Search size={16} />
        <input
          autoFocus
          aria-label="搜索资产文件夹"
          placeholder="搜索分类、文件夹、图片或标签"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="folder-picker-list">
        {folders.map(({ folder, assets, category }) => {
          const linked = project?.linkedAssetFolderIds?.includes(folder.id);
          const missing = assets.filter(
            (a) =>
              !project?.assets.some(
                (p) => p.sharedAssetId === a.id && isActiveItem(p),
              ),
          ).length;
          return (
            <article key={folder.id}>
              <div className="folder-picker-preview">
                {assets.slice(0, 3).map((asset) => (
                  <img key={asset.id} src={asset.url} alt="" loading="lazy" />
                ))}
                {!assets.length && <FolderOpen size={26} />}
              </div>
              <div className="folder-picker-info">
                <small>{category}</small>
                <strong>{assetFolderPath(state, folder.id)}</strong>
                <span>
                  {assets.length} 张图片
                  {linked && (
                    <>
                      {" "}
                      · <Link2 size={12} />
                      已关联{missing > 0 ? ` · ${missing} 张待补充` : ""}
                    </>
                  )}
                </span>
              </div>
              <div className="folder-picker-actions">
                <button
                  className="button primary"
                  disabled={!assets.length}
                  onClick={() => {
                    try {
                      onUse(folder.id);
                      onClose();
                    } catch (error) {
                      setError((error as Error).message);
                    }
                  }}
                >
                  {linked ? "调用文件夹" : "关联并调用"}
                </button>
                {linked && onUnlink && (
                  <button
                    className="folder-picker-unlink"
                    onClick={() => onUnlink(folder.id)}
                  >
                    解除关联
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {!folders.length && (
          <div className="empty-state">
            <FolderOpen size={28} />
            <p>
              {query ? "没有匹配的文件夹" : "先在资产库创建文件夹并加入图片。"}
            </p>
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>已调用的图片保留独立副本；解除关联不会删除项目中的图片。</footer>
    </dialog>
  );
}
