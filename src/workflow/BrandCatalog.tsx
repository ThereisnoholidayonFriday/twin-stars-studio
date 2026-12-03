import { Palette, Plus, Search, ChevronRight, Pencil } from "lucide-react";
import { useState } from "react";
import { AttachmentCard } from "./AttachmentCards";
import { api, download } from "./api";
import type { LibraryItem, Project } from "./types";
export function BrandCatalog({
  rows,
  status,
  setStatus,
  open,
  project,
  capture,
  busy,
}: {
  rows: LibraryItem[];
  status: string;
  setStatus: (s: string) => void;
  open: (i?: LibraryItem) => void;
  project?: Project;
  capture: () => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const state = (i: LibraryItem) =>
    i.deleted ? "deleted" : i.archived ? "archived" : "active";
  const filtered = rows.filter(
    (i) =>
      state(i) === status &&
      `${i.name} ${i.tags} ${i.category}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const item = filtered.find((i) => i.id === selected) || filtered[0];
  const colors = [
    ...new Set(item?.metadata?.colors?.match(/#[0-9a-f]{6}\b/gi) || []),
  ];
  return (
    <section className="ios-brands">
      <header className="ios-page-header">
        <h1>品牌规范</h1>
        <div className="actions">
          {project && (
            <button disabled={busy} onClick={capture}>
              保存项目规范
            </button>
          )}
          <button className="primary" onClick={() => open()}>
            <Plus size={16} />
            新建品牌
          </button>
        </div>
      </header>
      <div className="ios-brand-layout">
        <aside className="ios-brand-sidebar">
          <label className="home-search">
            <Search size={15} />
            <input
              aria-label="搜索品牌"
              placeholder="搜索品牌"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <nav className="segmented" aria-label="品牌状态">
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
                {label} {rows.filter((i) => state(i) === id).length}
              </button>
            ))}
          </nav>
          <div className="ios-brand-list">
            {filtered.map((i) => (
              <button
                key={i.id}
                className={item?.id === i.id ? "selected" : ""}
                onClick={() => setSelected(i.id)}
              >
                <span className="brand-monogram small">
                  {i.name.slice(0, 1)}
                </span>
                <span>
                  <strong>{i.name}</strong>
                  <small>
                    {i.category || "品牌规范"} · v{i.version}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </aside>
        {item ? (
          <article className="ios-brand-overview">
            <div className="brand-hero">
              <span className="brand-monogram">{item.name.slice(0, 2)}</span>
              <div>
                <h2>{item.name}</h2>
                <p>
                  {item.files.length} 份品牌资料 · v{item.version}
                </p>
              </div>
              <button onClick={() => open(item)}>
                <Pencil size={15} />
                {status === "active" ? "编辑品牌" : "查看与恢复"}
              </button>
            </div>
            <div className="brand-overview-sections">
              <section>
                <h3>色彩与背景</h3>
                {!!colors.length && (
                  <div className="brand-swatches">
                    {colors.map((color) => (
                      <div key={color}>
                        <i style={{ background: color }} />
                        <span>{color}</span>
                      </div>
                    ))}
                  </div>
                )}
                <p>{item.metadata?.colors || "尚未设置色彩规范"}</p>
              </section>
              <section>
                <h3>排版与留白</h3>
                <p>{item.metadata?.layout || "尚未设置排版规范"}</p>
              </section>
              {item.text && (
                <section>
                  <h3>品牌说明与保护要求</h3>
                  <p>{item.text}</p>
                </section>
              )}
              {[
                ["manual", "品牌手册"],
                ["font", "字体文件"],
                ["logo", "Logo 与标志"],
              ].map(([group, label]) => (
                <section key={group}>
                  <h3>{label}</h3>
                  <div className="attachment-strip">
                    {item.files
                      .filter((f) => (f.group || "manual") === group)
                      .map((f) => (
                        <AttachmentCard
                          key={f.id}
                          item={item}
                          file={f}
                          onDownload={() =>
                            void api
                              .call<{ data: string; name: string }>(
                                "library.read",
                                {
                                  id: item.id,
                                  version: item.version,
                                  fileId: f.id,
                                  download: true,
                                },
                              )
                              .then((r) => download(r.data, r.name))
                              .catch((e) => setError(e.message))
                          }
                        />
                      ))}
                  </div>
                  {!item.files.some((f) => (f.group || "manual") === group) && (
                    <p className="muted">暂无文件</p>
                  )}
                </section>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
          </article>
        ) : (
          <div className="home-empty">
            <Palette size={40} />
            <h2>
              {status === "active"
                ? "创建第一个品牌"
                : status === "archived"
                  ? "没有已归档品牌"
                  : "回收站为空"}
            </h2>
            <p>品牌手册、字体、Logo 与设计规范保存在一起。</p>
            {status === "active" && (
              <button className="primary" onClick={() => open()}>
                新建品牌
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
