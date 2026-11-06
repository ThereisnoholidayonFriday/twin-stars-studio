import { useEffect, useRef, useState } from "react";
import { Folder, Layers, Pencil, Plus, Tag, X } from "lucide-react";
import type { StudioState } from "../types";
import {
  assetFolderCategoryId,
  assetFolderPath,
  assetTags,
  folderContains,
  matchesAssetCategory,
  organizeAssets,
  removeAssetGroup,
  saveAssetGroup,
  updateAssetTags,
  type OrganizationKind,
} from "../assetOrganization";
import "./AssetOrganization.css";

type Props = {
  state: StudioState;
  folder: string;
  category: string;
  tag: string;
  onFolder: (id: string) => void;
  onCategory: (id: string) => void;
  onTag: (tag: string) => void;
  selected: string[];
  onClear: () => void;
  onUpdate: (change: (s: StudioState) => StudioState) => void;
  onNotify: (text: string) => void;
};
export default function AssetOrganization({
  state,
  folder,
  category,
  tag,
  onFolder,
  onCategory,
  onTag,
  selected,
  onClear,
  onUpdate,
  onNotify,
}: Props) {
  const [edit, setEdit] = useState<{
    kind: OrganizationKind | "tags";
    id?: string;
    name: string;
    parentId?: string;
    categoryId?: string;
  } | null>(null);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (edit) dialog.current?.showModal();
  }, [!!edit]);
  const folders = state.assetFolders || [],
    categories = state.assetCategories || [];
  const assets = (state.sharedAssets || []).filter(
    (a) => !a.deletedAt && !a.archivedAt,
  );
  const scopedAssets = assets.filter((a) =>
    matchesAssetCategory(state, a, category),
  );
  const currentFolder = folders.find((f) => f.id === folder),
    currentCategory = categories.find((c) => c.id === category);
  const visibleFolders = folders.filter(
    (f) =>
      !category ||
      (category === "__none"
        ? !assetFolderCategoryId(state, f.id)
        : assetFolderCategoryId(state, f.id) === category) ||
      scopedAssets.some((a) => folderContains(state, f.id, a.folderId)),
  );
  const tags = assetTags({
    ...state,
    sharedAssets: scopedAssets.filter(
      (a) =>
        !folder ||
        (folder === "__none"
          ? !folders.some((f) => f.id === a.folderId)
          : folderContains(state, folder, a.folderId)),
    ),
  });
  const start = (value: NonNullable<typeof edit>) => {
    setError("");
    setEdit(value);
  };
  const selectCategory = (id: string) => {
    onCategory(id);
    onFolder("");
    onTag("");
  };
  return (
    <section className="asset-organization" aria-label="分类、文件夹与标签">
      <div className="asset-folder-heading">
        <strong>
          <Layers size={16} />
          分类
        </strong>
        <button onClick={() => start({ kind: "category", name: "" })}>
          <Plus size={14} />
          新建分类
        </button>
        {currentCategory && (
          <>
            <button
              onClick={() => start({ kind: "category", ...currentCategory })}
            >
              <Pencil size={13} />
              重命名分类
            </button>
            <button
              onClick={() => {
                onUpdate((s) => removeAssetGroup(s, "category", category));
                selectCategory("");
                onNotify("已移除分类，文件夹与图片均已保留。");
              }}
            >
              移除分类
            </button>
          </>
        )}
      </div>
      <div className="asset-folder-list" aria-label="资产分类">
        <button
          className={!category ? "active" : ""}
          onClick={() => selectCategory("")}
        >
          全部分类 <small>{assets.length}</small>
        </button>
        <button
          className={category === "__none" ? "active" : ""}
          onClick={() => selectCategory("__none")}
        >
          未分类{" "}
          <small>
            {
              assets.filter((a) => matchesAssetCategory(state, a, "__none"))
                .length
            }
          </small>
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            className={category === c.id ? "active" : ""}
            onClick={() => selectCategory(c.id)}
          >
            <Layers size={14} />
            {c.name}
            <small>
              {
                assets.filter((a) => matchesAssetCategory(state, a, c.id))
                  .length
              }
            </small>
          </button>
        ))}
      </div>
      <div className="asset-folder-heading">
        <strong>
          <Folder size={16} />
          文件夹
        </strong>
        <button
          onClick={() =>
            start({
              kind: "folder",
              name: "",
              parentId: currentFolder?.id,
              categoryId: currentFolder
                ? assetFolderCategoryId(state, currentFolder.id) || ""
                : currentCategory?.id || "",
            })
          }
        >
          <Plus size={14} />
          {currentFolder ? "新建子文件夹" : "新建文件夹"}
        </button>
        {currentFolder && (
          <>
            <button
              aria-label="编辑当前文件夹"
              onClick={() =>
                start({
                  kind: "folder",
                  ...currentFolder,
                  categoryId:
                    assetFolderCategoryId(state, currentFolder.id) || "",
                })
              }
            >
              <Pencil size={13} />
              编辑文件夹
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
      <div className="asset-folder-list" aria-label="资产文件夹">
        <button
          className={!folder ? "active" : ""}
          onClick={() => onFolder("")}
        >
          全部文件夹 <small>{scopedAssets.length}</small>
        </button>
        <button
          className={folder === "__none" ? "active" : ""}
          onClick={() => onFolder("__none")}
        >
          未分文件夹{" "}
          <small>
            {
              scopedAssets.filter(
                (a) => !folders.some((f) => f.id === a.folderId),
              ).length
            }
          </small>
        </button>
        {visibleFolders.map((f) => (
          <button
            key={f.id}
            title={assetFolderPath(state, f.id)}
            className={folder === f.id ? "active" : ""}
            onClick={() => onFolder(f.id)}
          >
            <Folder size={14} />
            {assetFolderPath(state, f.id)}
            <small>
              {
                scopedAssets.filter((a) =>
                  folderContains(state, f.id, a.folderId),
                ).length
              }
            </small>
          </button>
        ))}
      </div>
      <div className="asset-folder-heading">
        <strong>
          <Tag size={16} />
          标签
        </strong>
        <button
          disabled={!selected.length}
          onClick={() => start({ kind: "tags", name: "" })}
        >
          <Plus size={14} />
          为所选资产添加标签
        </button>
      </div>
      <div className="asset-folder-list asset-tag-list" aria-label="资产标签">
        <button className={!tag ? "active" : ""} onClick={() => onTag("")}>
          全部标签
        </button>
        <button
          className={tag === "__none" ? "active" : ""}
          onClick={() => onTag("__none")}
        >
          无标签
        </button>
        {tags.map((value) => (
          <button
            key={value}
            className={tag === value ? "active" : ""}
            onClick={() => onTag(value)}
          >
            # {value}
          </button>
        ))}
      </div>
      <div className="asset-organize-batch">
        <span>已选 {selected.length} 张</span>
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
              onNotify("分类已更新；与新分类不一致的文件夹归属已清除。");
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
              onNotify("所选资产已移动，并沿用目标文件夹的分类。");
            }
          }}
        >
          <option value="">移动到文件夹…</option>
          <option value="__none">未分文件夹</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {categories.find(
                (c) => c.id === assetFolderCategoryId(state, f.id),
              )?.name || "未分类"}{" "}
              / {assetFolderPath(state, f.id)}
            </option>
          ))}
        </select>
        {tag && tag !== "__none" && (
          <button
            disabled={!selected.length}
            onClick={() => {
              onUpdate((s) => updateAssetTags(s, selected, [tag], "remove"));
              onClear();
              onNotify("已移除所选资产的标签。");
            }}
          >
            移除标签「{tag}」
          </button>
        )}
        {selected.length > 0 && <button onClick={onClear}>取消选择</button>}
        <small>分类 → 文件夹 → 标签；文件夹包含其子文件夹。</small>
      </div>
      {edit && (
        <dialog
          ref={dialog}
          className="asset-group-dialog"
          aria-label={
            edit.kind === "tags"
              ? "添加资产标签"
              : (edit.id ? "编辑" : "新建") +
                (edit.kind === "folder" ? "文件夹" : "分类")
          }
          onCancel={() => setEdit(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              try {
                if (edit.kind === "tags") {
                  const tags = edit.name
                    .split(/[,，;；\n]/)
                    .map((value) => value.trim())
                    .filter(Boolean);
                  if (!tags.length) throw new Error("请输入标签。");
                  onUpdate((s) => updateAssetTags(s, selected, tags));
                  onNotify("标签已添加。");
                } else {
                  const kind = edit.kind;
                  saveAssetGroup(
                    state,
                    kind,
                    edit.name,
                    edit.id,
                    edit.parentId,
                    edit.categoryId,
                  );
                  onUpdate((s) =>
                    saveAssetGroup(
                      s,
                      kind,
                      edit.name,
                      edit.id,
                      edit.parentId,
                      edit.categoryId,
                    ),
                  );
                }
                setEdit(null);
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <header>
              <h2>
                {edit.kind === "tags"
                  ? "添加资产标签"
                  : (edit.id ? "编辑" : "新建") +
                    (edit.kind === "folder" ? "文件夹" : "分类")}
              </h2>
              <button
                type="button"
                aria-label="关闭编辑"
                onClick={() => setEdit(null)}
              >
                <X size={17} />
              </button>
            </header>
            <label>
              {edit.kind === "tags" ? "标签（用逗号分隔）" : "名称"}
              <input
                autoFocus
                required
                maxLength={edit.kind === "tags" ? 500 : 120}
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            {edit.kind === "folder" && (
              <>
                <label>
                  所属分类
                  <select
                    value={
                      edit.parentId
                        ? assetFolderCategoryId(state, edit.parentId) || ""
                        : edit.categoryId || ""
                    }
                    disabled={!!edit.parentId}
                    onChange={(e) =>
                      setEdit({ ...edit, categoryId: e.target.value })
                    }
                  >
                    <option value="">未分类</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  上级文件夹
                  <select
                    value={edit.parentId || ""}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        parentId: e.target.value || undefined,
                      })
                    }
                  >
                    <option value="">分类下的根目录</option>
                    {folders
                      .filter(
                        (f) =>
                          !edit.id || !folderContains(state, edit.id, f.id),
                      )
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {assetFolderPath(state, f.id)}
                        </option>
                      ))}
                  </select>
                </label>
                {edit.id && (
                  <p className="lifecycle-note">
                    调整所属分类时，子文件夹和其中的资产会一起移动。
                  </p>
                )}
              </>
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
