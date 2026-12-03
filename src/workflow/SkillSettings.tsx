import { useEffect, useRef, useState } from "react";
import {
  FileArchive,
  FileText,
  FolderOpen,
  Search,
  Sparkles,
} from "lucide-react";
import { api, uploads } from "./api";
import { SettingsDialog } from "./SettingsDialog";
import type { Dispatch } from "./Workspace";
import type { LibraryItem, Project, Workspace } from "./types";
import "./settings-editors.css";
const latest = (rows: LibraryItem[]) =>
  rows.filter(
    (item) =>
      !rows.some(
        (other) => other.id === item.id && other.version > item.version,
      ),
  );
export function SkillSettings({
  workspace,
  project,
  act,
  openProject,
}: {
  workspace?: Workspace;
  project?: Project;
  act: Dispatch;
  openProject?: (id: string) => void;
}) {
  const folder = useRef<HTMLInputElement>(null),
    zip = useRef<HTMLInputElement>(null),
    markdown = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [categoryName, setCategoryName] = useState(""),
    [options, setOptions] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<LibraryItem>();
  const [projectId, setProjectId] = useState(project?.id || "");
  const rows = (workspace?.libraries || []).filter(
    (i) => i.type === "skills" && !i.archived && !i.deleted,
  );
  const installed = latest(rows);
  const categories = [
    ...new Set([
      ...(options["skills.categories"] || []),
      ...installed.map((i) => i.category).filter(Boolean),
    ]),
  ];
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void api
      .call<Record<string, string[]>>("library.options")
      .then(setOptions)
      .catch(() => {});
  }, []);
  const install = async (files: FileList | null, archive = false) => {
    if (!files?.length) return;
    const chosen = Array.from(files);
    await run(async () => {
      const data = await uploads(chosen);
      data.forEach((file, index) => {
        file.name = chosen[index].webkitRelativePath || file.name;
      });
      const result = (await act(
        "library.installSkill",
        archive ? { archive: data[0] } : { uploads: data },
      )) as LibraryItem;
      setNotice(
        `已安装 ${result.name} · v${result.version}。项目继续保留之前选用的版本。`,
      );
    });
  };
  return (
    <div className="skill-settings">
      <section className="settings-section skill-install">
        <h2>安装 Skill</h2>
        <p>导入你自己的技能，将写作规范、分析方法或设计流程用于项目。</p>
        <div className="actions">
          <button
            className="primary"
            disabled={busy}
            onClick={() => folder.current?.click()}
          >
            <FolderOpen size={16} />
            安装文件夹
          </button>
          <button disabled={busy} onClick={() => zip.current?.click()}>
            <FileArchive size={16} />
            安装 ZIP
          </button>
          <button disabled={busy} onClick={() => markdown.current?.click()}>
            <FileText size={16} />
            安装 SKILL.md
          </button>
        </div>
        <small>
          文件夹或 ZIP 需包含
          SKILL.md。单文件适合纯文本技能；带参考文件的技能请安装完整文件夹。同名技能再次安装会保存为新版本。
        </small>
        <input
          ref={folder}
          aria-label="选择 Skill 文件夹"
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: "" }}
          onChange={(e) => {
            void install(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={zip}
          aria-label="选择 Skill ZIP"
          type="file"
          hidden
          accept=".zip"
          onChange={(e) => {
            void install(e.target.files, true);
            e.target.value = "";
          }}
        />
        <input
          ref={markdown}
          aria-label="选择 SKILL.md"
          type="file"
          hidden
          accept=".md"
          onChange={(e) => {
            void install(e.target.files);
            e.target.value = "";
          }}
        />
      </section>
      {notice && (
        <p role="status" className="skill-notice">
          {notice}
        </p>
      )}
      <section className="settings-section skill-installed">
        <div className="settings-list-heading">
          <h2>
            已安装 <small>{installed.length}</small>
          </h2>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await act("library.list");
                setOptions(await api.call("library.options"));
                setNotice("技能列表已刷新");
              })
            }
          >
            刷新列表
          </button>
        </div>
        <label>
          查找 Skill
          <div className="model-search">
            <Search size={16} />
            <input
              aria-label="查找 Skill"
              placeholder="搜索名称或描述"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </label>
        <div className="skill-project-context">
          <label>
            当前项目
            <select
              aria-label="Skill 目标项目"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">选择项目</option>
              {workspace?.projects
                .filter((p) => !p.archived && !p.deleted)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          {projectId && openProject && (
            <button onClick={() => openProject(projectId)}>打开项目</button>
          )}
        </div>
        <p className="muted">
          选用后，技能正文与参考资料参与项目策划。安装不会自动应用；附带脚本不执行。
        </p>
        <div className="skill-categories">
          <select
            aria-label="Skill 分类"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">全部</option>
            <option value="__none">未分类</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            aria-label="新分类名称"
            placeholder="新分类名称"
            value={categoryName}
            onChange={(e) => setCategoryName(e.target.value)}
          />
          <button
            disabled={!categoryName.trim() || busy}
            onClick={() =>
              void run(async () => {
                setOptions(
                  (await act("library.organize", {
                    type: "skills",
                    kind: "categories",
                    name: categoryName,
                  })) as Record<string, string[]>,
                );
                setCategoryName("");
              })
            }
          >
            添加分类
          </button>
        </div>
        <div className="installed-skill-list">
          {installed
            .filter(
              (i) =>
                (!category ||
                  (category === "__none"
                    ? !i.category
                    : i.category === category)) &&
                `${i.name} ${i.metadata?.notes || ""} ${i.tags}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )
            .map((i) => (
              <article className="installed-skill" key={i.id}>
                <span className="skill-item-icon">
                  <Sparkles size={20} />
                </span>
                <div>
                  <button className="skill-name" onClick={() => setEditing(i)}>
                    {i.name}
                  </button>
                  <p>
                    {i.metadata?.notes ||
                      i.text.replace(/^---[\s\S]*?---\s*/, "").slice(0, 140)}
                  </p>
                  <small>
                    {i.category || "未分类"} · v{i.version} · {i.files.length}{" "}
                    个文件
                  </small>
                </div>
                <button
                  disabled={!projectId || busy}
                  onClick={() =>
                    void run(async () => {
                      await act("library.apply", {
                        id: i.id,
                        version: i.version,
                        projectId,
                      });
                      setNotice(`已将 ${i.name} · v${i.version} 选用于项目`);
                    })
                  }
                >
                  选用于项目
                </button>
              </article>
            ))}
        </div>
        {!installed.length && (
          <p className="skill-empty">
            还没有安装 Skill，从上方选择文件即可开始。
          </p>
        )}
      </section>
      {editing && (
        <SkillDetail
          item={editing}
          versions={rows.filter((i) => i.id === editing.id)}
          categories={categories}
          close={() => setEditing(undefined)}
          act={act}
          projectId={projectId}
        />
      )}
    </div>
  );
}
function SkillDetail({
  item,
  versions,
  categories,
  close,
  act,
  projectId,
}: {
  item: LibraryItem;
  versions: LibraryItem[];
  categories: string[];
  close: () => void;
  act: Dispatch;
  projectId: string;
}) {
  const [draft, setDraft] = useState(item),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const newest = Math.max(...versions.map((i) => i.version));
  const baseVersion = useRef(newest);
  return (
    <SettingsDialog
      title={draft.name}
      subtitle="技能内容与配套文件按版本保留。"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            let data: { name: string; data: string }[] = [];
            if (draft.text !== item.text) {
              data = await uploads([
                new File([draft.text], "SKILL.md", { type: "text/markdown" }),
              ]);
            }
            await act("library.save", {
              ...draft,
              expectedVersion: baseVersion.current,
              restoreVersion: draft.version < newest ? draft.version : undefined,
              keepFileIds: data.length
                ? draft.files
                    .filter((f) => !/(^|\/)SKILL\.md$/i.test(f.name))
                    .map((f) => f.id)
                : draft.files.map((f) => f.id),
              uploads: data,
            });
            close();
          } catch (e) {
            setNotice((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy} className="settings-dialog-body">
          <div className="two-fields">
            <label>
              版本
              <select
                value={draft.version}
                onChange={(e) =>
                  setDraft(
                    versions.find((i) => i.version === Number(e.target.value))!,
                  )
                }
              >
                {versions.map((i) => (
                  <option key={i.version} value={i.version}>
                    v{i.version}
                  </option>
                ))}
              </select>
            </label>
            <label>
              分类
              <input
                list="skill-category-options"
                value={draft.category}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value })
                }
              />
              <datalist id="skill-category-options">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </div>
          <label>
            技能正文
            <textarea
              rows={13}
              value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            />
          </label>
          <details>
            <summary>配套文件 · {draft.files.length}</summary>
            <ul>
              {draft.files.map((f) => (
                <li key={f.id}>{f.name}</li>
              ))}
            </ul>
          </details>
          {notice && <p role="status">{notice}</p>}
        </fieldset>
        <footer className="settings-dialog-footer">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await act("library.remove", { id: item.id });
                close();
              } catch (e) {
                setNotice((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            归档 Skill
          </button>
          <span />
          <button
            type="button"
            disabled={!projectId || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await act("library.apply", {
                  projectId,
                  id: draft.id,
                  version: draft.version,
                });
                close();
              } catch (e) {
                setNotice((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            选用此版本
          </button>
          <button
            className="primary"
            type="submit"
            disabled={busy || !draft.text.trim()}
          >
            保存新版本
          </button>
        </footer>
      </form>
    </SettingsDialog>
  );
}
