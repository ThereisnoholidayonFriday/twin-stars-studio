import { useEffect, useRef, useState } from "react";
import {
  Folder,
  FolderPlus,
  Search,
  ArrowRight,
  X,
  Upload,
  LayoutGrid,
  List,
  MessageSquare,
  Images,
} from "lucide-react";
import type { ProjectRow } from "./types";
import { states, uploads } from "./api";
import type { Dispatch } from "./Workspace";

export function WorkbenchHome({
  projects,
  open,
  create,
  act,
}: {
  projects: ProjectRow[];
  open: (id: string) => void;
  create: () => void;
  act: Dispatch;
}) {
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState("grid");
  const active = projects
    .filter((p) => !p.archived && !p.deleted)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const filtered = active.filter((p) =>
    p.name.toLowerCase().includes(query.toLowerCase()),
  );
  const recent = active[0];
  return (
    <section className="ios-home">
      <header className="ios-page-header">
        <h1>工作空间</h1>
        <button className="primary" onClick={create}>
          <FolderPlus size={17} />
          新建项目
        </button>
      </header>
      {recent && (
        <section className="home-continue">
          <div>
            <small>{recent.kind === "canvas" ? "继续创作" : recent.projectMode === "chat" ? "继续历史对话" : "继续制作"}</small>
            <h2>{recent.name}</h2>
            <p>
              {recent.kind === "canvas" ? "灵感画布" : recent.projectMode === "chat" ? "历史对话" : states[recent.state] || recent.state}
              {recent.slots ? ` · ${recent.slots} 个图位` : ""}
            </p>
          </div>
          <button className="primary" onClick={() => open(recent.id)}>
            打开项目
            <ArrowRight size={16} />
          </button>
        </section>
      )}
      <div className="home-project-toolbar">
        <h2>
          全部项目 <small>{active.length}</small>
        </h2>
        <label className="home-search">
          <Search size={16} />
          <input
            aria-label="搜索全部项目"
            placeholder="搜索项目"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="segmented">
          <button
            aria-label="网格视图"
            aria-pressed={layout === "grid"}
            onClick={() => setLayout("grid")}
          >
            <LayoutGrid size={17} />
          </button>
          <button
            aria-label="列表视图"
            aria-pressed={layout === "list"}
            onClick={() => setLayout("list")}
          >
            <List size={17} />
          </button>
        </div>
      </div>
      <div className={"home-projects " + layout}>
        {filtered.map((p) => (
          <button
            className="home-project"
            key={p.id}
            onClick={() => open(p.id)}
          >
            {p.kind === "canvas" ? <MessageSquare size={32} /> : <Folder size={32} />}
            <span>
              <strong>{p.name}</strong>
              <small>
                {p.kind === "canvas" ? "灵感画布" : p.projectMode === "chat" ? "历史对话" : `视觉制作 · ${states[p.state] || p.state} · ${p.slots || 0} 个图位`}
              </small>
              <small>
                {new Date(p.updatedAt).toLocaleDateString("zh-CN")} 更新
              </small>
            </span>
            <ArrowRight size={17} />
          </button>
        ))}
      </div>
      {!filtered.length && (
        <div className="home-empty">
          <FolderPlus size={42} />
          <h2>{query ? "没有找到项目" : "新建你的第一个项目"}</h2>
          <p>
            {query
              ? "试试其他项目名称。"
              : "一个项目集中保存产品资料、图需、制作方案和图片。"}
          </p>
          {!query && (
            <button className="primary" onClick={create}>
              新建项目
            </button>
          )}
        </div>
      )}
      <label className="text-upload home-import">
        <Upload size={15} />
        导入项目资料包
        <input
          type="file"
          accept=".zip"
          onChange={async (e) => {
            const input = e.currentTarget;
            if (input.files?.length) {
              const [f] = await uploads(input.files);
              void act("workspace.import", f).catch(() => {});
              input.value = "";
            }
          }}
        />
      </label>
    </section>
  );
}

export function NewProjectDialog({
  close,
  act,
}: {
  close: () => void;
  act: Dispatch;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"canvas" | "production">("canvas");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
    return () => dialog.current?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ios-new-project"
      onCancel={close}
      aria-labelledby="new-project-title"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          try {
            await act("project.create", { name: name.trim(), kind });
            close();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2 id="new-project-title">新建项目</h2>
          <button type="button" aria-label="关闭新建项目" onClick={close}>
            <X size={20} />
          </button>
        </header>
        <p>给这次创作起个名字，选择适合你的方式。</p>
        <label>
          项目名称
          <input
            aria-label="项目名称"
            autoFocus
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <fieldset className="project-kind-options">
          <legend>这次想做什么？</legend>
          <label className={kind === "canvas" ? "selected" : ""}>
            <input type="radio" name="project-kind" value="canvas" checked={kind === "canvas"} onChange={() => setKind("canvas")} />
            <MessageSquare size={22} />
            <strong>灵感画布</strong>
            <span>自由对话、图片编辑，在画布中探索和生成图片</span>
          </label>
          <label className={kind === "production" ? "selected" : ""}>
            <input type="radio" name="project-kind" value="production" checked={kind === "production"} onChange={() => setKind("production")} />
            <Images size={22} />
            <strong>视觉制作</strong>
            <span>资料分析、完整方案与成套图片制作</span>
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? "正在创建…" : "创建项目"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
