import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FolderOpen, Link2, Search, X } from "lucide-react";
import type { StudioState } from "../types";
import {
  assetFolderCategoryId,
  assetFolderPath,
  matchesAssetQuery,
} from "../assetOrganization";
import "./AssetFolderPicker.css";
import { currentFolderAssets, folderReference, folderReferenceAssets } from '../assetFolderVersions';
import AssetFolderVersionDetails from './AssetFolderVersionDetails';

export default function AssetFolderPicker({
  state,
  projectId,
  onUse,
  onUnlink,
  onUpdateVersion,
  onClose,
}: {
  state: StudioState;
  projectId: string;
  onUse: (folderId: string) => void;
  onUnlink?: (folderId: string) => void;
  onUpdateVersion?: (folderId: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const project = state.projects.find((p) => p.id === projectId);
  const availableFolders = [...(state.assetFolders || [])];
  for (const reference of project?.assetFolderReferences || []) if (!availableFolders.some(folder => folder.id === reference.folderId)) availableFolders.push({ id: reference.folderId, name: reference.folderName });
  const folders = availableFolders
    .map((folder) => ({
      folder,
      assets: currentFolderAssets(state, folder.id),
      category:
        state.assetCategories?.find(
          (c) => c.id === assetFolderCategoryId(state, folder.id),
        )?.name || "未分类",
    }))
    .filter(
      ({ folder, assets, category }) =>
        !query.trim() ||
        `${category} ${folder.name} ${assetFolderPath(state, folder.id)}`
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
        整夹关联会固定成员和版本。再次调用使用已保存的副本；采用新版前可查看差异，旧引用保留。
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
          const reference = project && folderReference(project, folder.id);
          const previews = reference && project ? folderReferenceAssets(project, folder.id) : assets;
          return (
            <article key={folder.id}>
              <div className="folder-picker-preview">
                {previews.slice(0, 3).map((asset) => (
                  <img key={asset.id} src={asset.url} alt="" loading="lazy" />
                ))}
                {!assets.length && <FolderOpen size={26} />}
              </div>
              <div className="folder-picker-info">
                <small>{category}</small>
                <strong>{state.assetFolders?.some(item => item.id === folder.id) ? assetFolderPath(state, folder.id) : `${folder.name}（源文件夹已移除）`}</strong>
                <span>
                  {assets.length} 张图片
                  {linked && (
                    <>
                      {" "}
                      · <Link2 size={12} />
                      已关联{reference ? ` · 固定 ${reference.members.length} 张` : ' · 待固定旧关联'}
                    </>
                  )}
                </span>
                {(linked || reference) && <AssetFolderVersionDetails state={state} projectId={projectId} folderId={folder.id} onUpdateVersion={onUpdateVersion} />}
              </div>
              <div className="folder-picker-actions">
                <button
                  className="button primary"
                  disabled={!assets.length && !reference}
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
