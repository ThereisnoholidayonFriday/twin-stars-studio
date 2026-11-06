import { useEffect, useRef, useState } from "react";
import { Folder, Pencil, Plus, X } from "lucide-react";
import type { StudioState } from "../types";
import {
  assetFolderPath,
  folderContains,
  organizeAssets,
  removeAssetGroup,
  saveAssetGroup,
  type OrganizationKind,
} from "../assetOrganization";
import "./AssetOrganization.css";
type Props = {
  state: StudioState;
  folder: string;
  category: string;
  onFolder: (id: string) => void;
  onCategory: (id: string) => void;
  selected: string[];
  onClear: () => void;
  onUpdate: (change: (s: StudioState) => StudioState) => void;
  onNotify: (text: string) => void;
};
export default function AssetOrganization({
  state,
  folder,
  category,
  onFolder,
  onCategory,
  selected,
  onClear,
  onUpdate,
  onNotify,
}: Props) {
  const [edit, setEdit] = useState<{
      kind: OrganizationKind;
      id?: string;
      name: string;
      parentId?: string;
    } | null>(null),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (edit) dialog.current?.showModal();
  }, [!!edit]);
  const folders = state.assetFolders || [],
    categories = state.assetCategories || [],
    assets = (state.sharedAssets || []).filter(
      (a) => !a.deletedAt && !a.archivedAt,
    );
  const currentFolder = folders.find((f) => f.id === folder),
    currentCategory = categories.find((c) => c.id === category);
  const start = (value: NonNullable<typeof edit>) => {
    setError("");
    setEdit(value);
  };
  return (
    <section className="asset-organization" aria-label="文件夹与分类">
      <div className="asset-folder-heading">
        <strong>
          <Folder size={16} />
          文件夹
        </strong>
        <button
          onClick={() =>
            start({ kind: "folder", name: "", parentId: currentFolder?.id })
          }
        >
          <Plus size={14} />
          {currentFolder ? "新建子文件夹" : "新建文件夹"}
        </button>
        {currentFolder && (
          <>
            <button
              aria-label="重命名当前文件夹"
              onClick={() => start({ kind: "folder", ...currentFolder })}
            >
              <Pencil size={13} />
              重命名
            </button>
            <button
              title="移除文件夹，图片与子文件夹回到上一级"
              onClick={() => {
                onUpdate((s) => removeAssetGroup(s, "folder", folder));
                onFolder(currentFolder.parentId || "");
                onNotify("已移除文件夹，图片和子文件夹已保留在上一级。");
              }}
            >
              移除文件夹
            </button>
          </>
        )}
      </div>
      <div className="asset-folder-list">
        <button
          className={!folder ? "active" : ""}
          onClick={() => onFolder("")}
        >
          全部资产 <small>{assets.length}</small>
        </button>
        <button
          className={folder === "__none" ? "active" : ""}
          onClick={() => onFolder("__none")}
        >
          未分文件夹{" "}
          <small>
            {
              assets.filter((a) => !folders.some((f) => f.id === a.folderId))
                .length
            }
          </small>
        </button>
        {folders.map((f) => (
          <button
            key={f.id}
            title={assetFolderPath(state, f.id)}
            className={folder === f.id ? "active" : ""}
            onClick={() => onFolder(f.id)}
          >
            <Folder size={14} />
            {assetFolderPath(state, f.id)}{" "}
            <small>
              {
                assets.filter((a) => folderContains(state, f.id, a.folderId))
                  .length
              }
            </small>
          </button>
        ))}
      </div>
      <div className="asset-category-row">
        <strong>分类</strong>
        <select
          aria-label="筛选资产分类"
          value={category}
          onChange={(e) => onCategory(e.target.value)}
        >
          <option value="">全部分类</option>
          <option value="__none">未分类</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button onClick={() => start({ kind: "category", name: "" })}>
          ＋ 新建分类
        </button>
        {currentCategory && (
          <>
            <button
              onClick={() => start({ kind: "category", ...currentCategory })}
            >
              重命名分类
            </button>
            <button
              onClick={() => {
                onUpdate((s) => removeAssetGroup(s, "category", category));
                onCategory("");
                onNotify("已移除分类，图片保留为未分类。");
              }}
            >
              移除分类
            </button>
          </>
        )}
      </div>
      <div className="asset-organize-batch">
        <span>已选 {selected.length} 张</span>
        <select
          aria-label="将所选资产移动到文件夹"
          value=""
          disabled={!selected.length}
          onChange={(e) => {
            const value = e.target.value;
            if (value) {
              onUpdate((s) =>
                organizeAssets(s, selected, {
                  folderId: value === "__none" ? undefined : value,
                }),
              );
              onClear();
              onNotify("所选资产已移动。");
            }
          }}
        >
          <option value="">移动到文件夹…</option>
          <option value="__none">未分文件夹</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {assetFolderPath(state, f.id)}
            </option>
          ))}
        </select>
        <select
          aria-label="设置所选资产分类"
          value=""
          disabled={!selected.length}
          onChange={(e) => {
            const value = e.target.value;
            if (value) {
              onUpdate((s) =>
                organizeAssets(s, selected, {
                  categoryId: value === "__none" ? undefined : value,
                }),
              );
              onClear();
              onNotify("所选资产的分类已更新。");
            }
          }}
        >
          <option value="">设置分类…</option>
          <option value="__none">未分类</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {selected.length > 0 && <button onClick={onClear}>取消选择</button>}
        <small>文件夹包含子文件夹中的图片；导入时沿用当前文件夹与分类。</small>
      </div>
      {edit && (
        <dialog
          ref={dialog}
          className="asset-group-dialog"
          aria-label={`${edit.id ? "重命名" : "新建"}${edit.kind === "folder" ? "文件夹" : "分类"}`}
          onCancel={() => setEdit(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                saveAssetGroup(
                  state,
                  edit.kind,
                  edit.name,
                  edit.id,
                  edit.parentId,
                );
                onUpdate((s) =>
                  saveAssetGroup(
                    s,
                    edit.kind,
                    edit.name,
                    edit.id,
                    edit.parentId,
                  ),
                );
                setEdit(null);
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <header>
              <h2>
                {edit.id ? "重命名" : "新建"}
                {edit.kind === "folder" ? "文件夹" : "分类"}
              </h2>
              <button
                type="button"
                aria-label="关闭分类编辑"
                onClick={() => setEdit(null)}
              >
                <X size={17} />
              </button>
            </header>
            <label>
              名称
              <input
                autoFocus
                required
                maxLength={120}
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            {edit.kind === "folder" && (
              <label>
                上级文件夹
                <select
                  value={edit.parentId || ""}
                  onChange={(e) =>
                    setEdit({ ...edit, parentId: e.target.value || undefined })
                  }
                >
                  <option value="">根目录</option>
                  {folders
                    .filter(
                      (f) => !edit.id || !folderContains(state, edit.id, f.id),
                    )
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {assetFolderPath(state, f.id)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <footer>
              <button type="button" onClick={() => setEdit(null)}>
                取消
              </button>
              <button className="button primary">保存</button>
            </footer>
          </form>
        </dialog>
      )}
    </section>
  );
}
