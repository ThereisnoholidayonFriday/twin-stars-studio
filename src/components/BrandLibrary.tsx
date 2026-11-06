import { useState } from "react";
import {
  applyBrand,
  brandFields,
  createBrand,
  saveBrand,
} from "../brandLibrary";
import {
  BookOpen,
  CaseSensitive,
  Grid2X2,
  Palette,
  Shapes,
} from "lucide-react";
import type { BrandProfile, Project, StudioState } from "../types";
import LocalFiles from "./LocalFiles";
import "./BrandLibrary.css";

export default function BrandLibrary({
  state,
  project,
  onUpdate,
  onNotify,
}: {
  state: StudioState;
  project?: Project;
  onUpdate: (updater: (state: StudioState) => StudioState) => void;
  onNotify: (message: string) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const brands = (state.brands || []).filter((b) =>
    showArchived ? !!b.archivedAt : !b.archivedAt,
  );
  const selected =
    brands.find((b) => b.id === state.activeBrandId) ||
    brands.find((b) => b.id === project?.brandProfileId) ||
    brands[0];
  const add = (source?: Project | BrandProfile) => {
    const profile = {
      ...createBrand(),
      ...(source ? brandFields(source) : {}),
      ...(source
        ? { brand: source.brand ? source.brand + " 副本" : "项目品牌" }
        : {}),
    };
    onUpdate((prev) => ({
      ...saveBrand(prev, profile),
      activeBrandId: profile.id,
    }));
    setShowArchived(false);
  };
  const change = (patch: Partial<BrandProfile>) => {
    if (!selected) return;
    onUpdate((prev) => {
      const current = prev.brands?.find((b) => b.id === selected.id);
      return current ? saveBrand(prev, { ...current, ...patch }) : prev;
    });
  };
  return (
    <div className="bl-page">
      <header className="bl-heading">
        <span>BRAND LIBRARY</span>
        <h1>品牌规范</h1>
        <p>收藏多个品牌的手册与设计规则，选择后应用到项目。</p>
      </header>
      <div className="bl-library-toolbar">
        <label>
          选择品牌 · {brands.length} 个
          <select
            aria-label="选择品牌"
            value={selected?.id || ""}
            onChange={(e) => {
              const id = e.target.value;
              onUpdate((prev) => ({ ...prev, activeBrandId: id }));
            }}
          >
            {!brands.length && (
              <option value="">
                {showArchived ? "暂无已归档品牌" : "暂无品牌"}
              </option>
            )}
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.brand || "未命名品牌"}
              </option>
            ))}
          </select>
        </label>
        <button className="button primary" onClick={() => add()}>
          ＋ 新建品牌
        </button>
        {selected && (
          <button className="button" onClick={() => add(selected)}>
            复制品牌
          </button>
        )}
        <label className="bl-archive-toggle">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          已归档
        </label>
      </div>
      {project && (
        <div className="bl-summary">
          <BookOpen size={21} />
          <div>
            <strong>当前项目：{project.name}</strong>
            <span>
              已应用：{project.brand || "未设置品牌"}
              。库内修改自动保存，应用后更新项目中的规范副本。
            </span>
          </div>
          <button className="button" onClick={() => add(project)}>
            保存项目规范为品牌
          </button>
          <button
            className="button primary"
            disabled={!selected || !!selected.archivedAt}
            onClick={() => {
              if (selected) {
                onUpdate((prev) => applyBrand(prev, selected.id, project.id));
                onNotify("品牌规范已应用到当前项目");
              }
            }}
          >
            应用到当前项目
          </button>
        </div>
      )}
      {selected ? (
        <>
          <div className="bl-profile-status">
            <span>
              {selected.archivedAt
                ? "此品牌已归档，恢复后可编辑和应用。"
                : "更改自动保存在本机"}
            </span>
            <button
              className="button"
              onClick={() =>
                change({
                  archivedAt: selected.archivedAt
                    ? undefined
                    : new Date().toISOString(),
                })
              }
            >
              {selected.archivedAt ? "恢复品牌" : "归档品牌"}
            </button>
          </div>
          <fieldset
            className="bl-editor-fieldset"
            disabled={!!selected.archivedAt}
          >
            <BrandEditor
              key={selected.id}
              project={selected}
              onChange={change}
              onNotify={onNotify}
            />
          </fieldset>
        </>
      ) : (
        <div className="bl-empty">
          {showArchived
            ? "没有已归档品牌。"
            : "新建品牌后，可以保存品牌文档、字体、色彩和排版规范。"}
        </div>
      )}
    </div>
  );
}
function BrandEditor({
  project,
  onChange,
  onNotify,
}: {
  project: BrandProfile;
  onChange: (patch: Partial<BrandProfile>) => void;
  onNotify: (message: string) => void;
}) {
  const guidance = project.brandGuidance || {
    fonts: "",
    layout: "",
    icons: "",
    colors: "",
  };
  return (
    <div className="bl-editor">
      <div className="bl-basics">
        <label>
          品牌名称
          <input
            value={project.brand}
            onChange={(event) => onChange({ brand: event.target.value })}
            placeholder="填写品牌名称"
          />
        </label>
        <label>
          主要图内语种
          <select
            value={project.language}
            onChange={(event) => onChange({ language: event.target.value })}
          >
            {[
              ...new Set([
                project.language,
                "简体中文",
                "繁体中文",
                "English",
                "日本語",
                "한국어",
              ]),
            ]
              .filter(Boolean)
              .map((language) => (
                <option key={language}>{language}</option>
              ))}
          </select>
        </label>
      </div>
      <LocalFiles
        key={project.id}
        documents={project.brandDocuments || []}
        scopeKey={`${project.id}:brand`}
        onDocumentsChange={(brandDocuments) => onChange({ brandDocuments })}
        onNotify={onNotify}
        title="品牌文档与素材"
        description="上传品牌手册、字体说明、标志或参考稿。原文件保存在本机，尚未自动提取设计规则。"
      />
      <div className="bl-section-heading">
        <h2>设计规则说明</h2>
        <p>已有手册可填写页码与重点；没有规定的项目可留空。</p>
      </div>
      <div className="bl-guidance-grid">
        {[
          {
            key: "fonts" as const,
            title: "字体与文字",
            icon: CaseSensitive,
            hint: "字体名称、字重、标题与正文字号、行距、替代字体…",
          },
          {
            key: "layout" as const,
            title: "排版与留白",
            icon: Grid2X2,
            hint: "图文比例、对齐方式、边距、版式参考、移动端阅读要求…",
          },
          {
            key: "icons" as const,
            title: "图标与标志",
            icon: Shapes,
            hint: "Logo安全距离、最小尺寸、图标线宽、允许与禁止的用法…",
          },
          {
            key: "colors" as const,
            title: "色彩与背景",
            icon: Palette,
            hint: "主色与辅助色（可写HEX值）、背景色、明暗比例、禁用色…",
          },
        ].map(({ key, title, icon: Icon, hint }) => (
          <label className="bl-guidance" key={key}>
            <span>
              <Icon size={17} />
              {title}
            </span>
            <textarea
              value={guidance[key]}
              onChange={(event) =>
                onChange({
                  brandGuidance: { ...guidance, [key]: event.target.value },
                })
              }
              placeholder={hint}
            />
          </label>
        ))}
      </div>
      <label className="bl-additional">
        <span>其他品牌说明与产品保护要求</span>
        <textarea
          value={project.brandRules}
          onChange={(event) => onChange({ brandRules: event.target.value })}
          placeholder="补充产品结构、材质、品牌标识、图内措辞、不可修改项等要求…"
        />
      </label>
      <p className="bl-note">
        品牌文档与说明独立保存在本机，应用到项目后供后续创作使用。
      </p>
    </div>
  );
}
