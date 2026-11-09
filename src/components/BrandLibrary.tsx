import { useEffect, useRef, useState } from "react";
import {
  applyBrand,
  brandFields,
  createBrand,
  editableBrandGuidance,
  saveBrand,
} from "../brandLibrary";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  Grid2X2,
  Loader2,
  Palette,
  Plus,
  Sparkles,
} from "lucide-react";
import type { BrandProfile, ModelConfig, Project, StudioState } from "../types";
import { supportsModelTask } from "../modelCapabilities";
import { readLocalFile } from "../localLibrary";
import {
  summarizeBrandDocuments,
  type BrandSummaryDraft,
} from "../brandSummary";
import LocalFiles from "./LocalFiles";
import "./BrandLibrary.css";

export default function BrandLibrary({
  state,
  project,
  onUpdate,
  onNotify,
  onBack,
}: {
  state: StudioState;
  project?: Project;
  onUpdate: (updater: (state: StudioState) => StudioState) => void;
  onNotify: (message: string) => void;
  onBack?: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const brands = (state.brands || []).filter((brand) =>
    showArchived ? !!brand.archivedAt : !brand.archivedAt,
  );
  const selected = state.brands?.find((brand) => brand.id === detailId);
  const open = (id: string) => {
    setDetailId(id);
    onUpdate((previous) => ({ ...previous, activeBrandId: id }));
  };
  const add = (source?: Project | BrandProfile) => {
    const profile = {
      ...createBrand(),
      ...(source ? brandFields(source) : {}),
      ...(source
        ? { brand: source.brand ? `${source.brand} 副本` : "项目品牌" }
        : {}),
    };
    onUpdate((previous) => ({
      ...saveBrand(previous, profile),
      activeBrandId: profile.id,
    }));
    setShowArchived(false);
    setDetailId(profile.id);
  };
  const change = (patch: Partial<BrandProfile>) => {
    if (!selected) return;
    onUpdate((previous) => {
      const current = previous.brands?.find(
        (brand) => brand.id === selected.id,
      );
      return current ? saveBrand(previous, { ...current, ...patch }) : previous;
    });
  };
  const backToLibrary = () => setDetailId(null);
  return (
    <div className="bl-page">
      <header className="bl-heading">
        {(selected || onBack) && (
          <button
            className="bl-back"
            onClick={selected ? backToLibrary : onBack}
          >
            <ArrowLeft size={15} />
            {selected ? "全部品牌" : project ? "返回项目" : "返回工作空间"}
          </button>
        )}
        <span>BRAND LIBRARY</span>
        <h1>{selected ? selected.brand || "未命名品牌" : "品牌规范"}</h1>
        <p>
          {selected
            ? "品牌文件与设计规范独立保存，随时应用到创作项目。"
            : "每个品牌都有独立的手册、字体包、标志和设计规范。"}
        </p>
      </header>
      {!selected ? (
        <>
          <div className="bl-library-toolbar">
            <div className="bl-tabs" aria-label="品牌状态">
              <button
                className={!showArchived ? "is-active" : ""}
                aria-pressed={!showArchived}
                onClick={() => setShowArchived(false)}
              >
                使用中{" "}
                <span>
                  {state.brands?.filter((brand) => !brand.archivedAt).length ||
                    0}
                </span>
              </button>
              <button
                className={showArchived ? "is-active" : ""}
                aria-pressed={showArchived}
                onClick={() => setShowArchived(true)}
              >
                已归档{" "}
                <span>
                  {state.brands?.filter((brand) => !!brand.archivedAt).length ||
                    0}
                </span>
              </button>
            </div>
            {project && (
              <button className="button" onClick={() => add(project)}>
                保存项目规范为品牌
              </button>
            )}
            <button className="button primary" onClick={() => add()}>
              <Plus size={15} />
              新建品牌
            </button>
          </div>
          {brands.length ? (
            <div className="bl-brand-grid">
              {brands.map((brand) => (
                <article className="bl-brand-card" key={brand.id}>
                  <button
                    className="bl-card-open"
                    aria-label={`管理品牌 ${brand.brand || "未命名品牌"}`}
                    onClick={() => open(brand.id)}
                  >
                    <BrandCover brand={brand} />
                    <div className="bl-card-title">
                      <strong>{brand.brand || "未命名品牌"}</strong>
                      <ArrowUpRight size={18} />
                    </div>
                    <p>
                      {brand.brandDocuments?.length || 0} 份手册 ·{" "}
                      {brand.brandFontDocuments?.length || 0} 份字体 ·{" "}
                      {brand.brandLogoDocuments?.length || 0} 份标志
                    </p>
                    <span className="bl-card-status">
                      {brand.archivedAt
                        ? "已归档"
                        : brand.brandSummary
                          ? "已整理品牌规范"
                          : "编辑品牌规范"}
                    </span>
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="bl-empty">
              <Palette size={28} />
              <p>{showArchived ? "没有已归档品牌" : "创建第一个品牌"}</p>
              <span>
                {showArchived
                  ? "归档品牌会保留全部原文件与规范。"
                  : "上传品牌手册和字体包，把常用规范整理在一起。"}
              </span>
              {!showArchived && (
                <button className="button primary" onClick={() => add()}>
                  <Plus size={14} />
                  新建品牌
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="bl-detail-actions">
            <span>
              {selected.archivedAt
                ? "此品牌已归档，恢复后可编辑和应用。"
                : "更改自动保存在本机"}
            </span>
            <button className="button" onClick={() => add(selected)}>
              <Copy size={14} />
              复制品牌
            </button>
            <button
              className="button"
              onClick={() => {
                const archived = !selected.archivedAt;
                change({
                  archivedAt: archived ? new Date().toISOString() : undefined,
                });
                setShowArchived(archived);
                backToLibrary();
              }}
            >
              {selected.archivedAt ? "恢复品牌" : "归档品牌"}
            </button>
            <button className="button primary" onClick={backToLibrary}>
              <Check size={14} />
              完成
            </button>
          </div>
          {project && (
            <div className="bl-summary">
              <BookOpen size={21} />
              <div>
                <strong>当前项目：{project.name}</strong>
                <span>
                  已应用：{project.brand || "未设置品牌"}
                  。应用后更新此项目的规范副本。
                </span>
              </div>
              <button
                className="button primary"
                disabled={!!selected.archivedAt}
                onClick={() => {
                  onUpdate((previous) =>
                    applyBrand(previous, selected.id, project.id),
                  );
                  onNotify("品牌规范已应用到当前项目");
                }}
              >
                应用到当前项目
              </button>
            </div>
          )}
          <fieldset
            className="bl-editor-fieldset"
            disabled={!!selected.archivedAt}
          >
            <BrandEditor
              key={selected.id}
              brand={selected}
              models={state.models}
              onChange={change}
              onNotify={onNotify}
            />
          </fieldset>
          <div className="bl-bottom-actions">
            <button className="button" onClick={backToLibrary}>
              <ArrowLeft size={14} />
              返回全部品牌
            </button>
            <button className="button primary" onClick={backToLibrary}>
              完成
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function BrandCover({ brand }: { brand: BrandProfile }) {
  const [logo, setLogo] = useState("");
  const document = brand.brandLogoDocuments?.find(
    (document) =>
      /\.(png|jpe?g|svg|ico)$/i.test(document.name) && document.storageKey,
  );
  useEffect(() => {
    let live = true,
      url = "";
    setLogo("");
    if (document?.storageKey)
      void readLocalFile(document.storageKey)
        .then((blob) => {
          if (!live || !blob) return;
          url = URL.createObjectURL(blob);
          setLogo(url);
        })
        .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [document?.storageKey]);
  const colors = [
    ...new Set(brand.brandGuidance?.colors.match(/#[0-9a-f]{6}\b/gi) || []),
  ].slice(0, 5);
  return (
    <div className="bl-cover">
      {logo ? (
        <img src={logo} alt={`${brand.brand} 标志`} />
      ) : (
        <span className="bl-cover-monogram">
          {brand.brand === "未命名品牌"
            ? "Aa"
            : brand.brand.trim().slice(0, 2) || "Aa"}
        </span>
      )}
      <div className="bl-cover-palette">
        {colors.length ? (
          colors.map((color) => <i key={color} style={{ background: color }} />)
        ) : (
          <span>品牌规范</span>
        )}
      </div>
    </div>
  );
}

function BrandEditor({
  brand,
  models,
  onChange,
  onNotify,
}: {
  brand: BrandProfile;
  models: ModelConfig[];
  onChange: (patch: Partial<BrandProfile>) => void;
  onNotify: (message: string) => void;
}) {
  const guidance = editableBrandGuidance(brand);
  const textModels = models.filter(
    (model) => supportsModelTask(model, "chat") && model.status !== "demo",
  );
  const [modelId, setModelId] = useState(
    textModels.find((model) => model.capabilities.includes("vision"))?.id ||
      textModels[0]?.id ||
      "",
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<BrandSummaryDraft | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const summarize = async () => {
    const model = textModels.find((model) => model.id === modelId);
    if (!model || busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError("");
    setDraft(null);
    try {
      const result = await summarizeBrandDocuments(
        brand.brandDocuments || [],
        model,
        controller.signal,
        setProgress,
      );
      if (!controller.signal.aborted) setDraft(result);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : "品牌规范读取失败；现有规范已保留。",
        );
    } finally {
      if (abort.current === controller) {
        setBusy(false);
        setProgress("");
        abort.current = null;
      }
    }
  };
  const sourceIds = (brand.brandDocuments || [])
    .map((document) => document.id)
    .sort()
    .join("|");
  const draftOutdated =
    !!draft && sourceIds !== [...draft.sourceDocumentIds].sort().join("|");
  const summaryOutdated =
    !!brand.brandSummary &&
    sourceIds !== [...brand.brandSummary.sourceDocumentIds].sort().join("|");
  return (
    <div className="bl-editor">
      <div className="bl-basics">
        <label>
          品牌名称
          <input
            value={brand.brand}
            onChange={(event) => onChange({ brand: event.target.value })}
            placeholder="填写品牌名称"
          />
        </label>
      </div>
      <LocalFiles
        documents={brand.brandDocuments || []}
        scopeKey={`${brand.id}:brand`}
        onDocumentsChange={(brandDocuments) => onChange({ brandDocuments })}
        onNotify={onNotify}
        title="品牌规范文档"
        description="上传品牌 PDF / PPT 手册，读取后由所选 AI 模型整理排版与色彩结论。"
        accept=".pdf,.ppt,.pptx,.txt,.md"
      />
      <div className="bl-extract-bar">
        <div>
          <Sparkles size={17} />
          <label>
            总结模型
            <select
              aria-label="品牌规范总结模型"
              value={
                textModels.some((model) => model.id === modelId) ? modelId : ""
              }
              disabled={busy}
              onChange={(event) => setModelId(event.target.value)}
            >
              <option value="" disabled>
                选择文字或视觉理解模型
              </option>
              {textModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                  {model.capabilities.includes("vision")
                    ? " · 可读页面"
                    : " · 仅读文字"}
                </option>
              ))}
            </select>
          </label>
        </div>
        {busy ? (
          <button
            className="button"
            onClick={() => {
              abort.current?.abort();
              setBusy(false);
              setProgress("");
            }}
          >
            停止总结
          </button>
        ) : (
          <button
            className="button primary"
            disabled={
              !textModels.some((model) => model.id === modelId) ||
              !brand.brandDocuments?.length
            }
            onClick={() => void summarize()}
          >
            <Sparkles size={14} />
            {brand.brandSummary ? "重新读取并总结" : "读取并总结规范"}
          </button>
        )}
      </div>
      <p className="bl-note">
        {textModels.length
          ? "文字与页面预览会发送给所选模型。总结先供预览，采用后写入下方规范。"
          : "请先在 API 设置中配置一个文字或视觉理解模型，再读取品牌规范。"}
      </p>
      {busy && (
        <p className="bl-progress" role="status">
          <Loader2 size={14} className="bl-spin" />
          {progress}
        </p>
      )}
      {error && (
        <p className="bl-error" role="alert">
          {error}
        </p>
      )}
      {draft && (
        <section
          className="bl-summary-preview"
          aria-label="品牌规范 AI 总结预览"
        >
          <h3>
            <Sparkles size={16} />
            品牌规范总结预览
          </h3>
          <div className="bl-preview-grid">
            <div>
              <h4>排版与留白</h4>
              <p>{draft.layout || "文档未说明"}</p>
            </div>
            <div>
              <h4>色彩与背景</h4>
              <p>{draft.colors || "文档未说明"}</p>
            </div>
          </div>
          {!!draft.warnings.length && (
            <details open>
              <summary>读取范围与提醒 · {draft.warnings.length}</summary>
              <ul>
                {draft.warnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            </details>
          )}
          {draftOutdated && (
            <p className="bl-error">品牌手册已变更，请重新总结后再采用。</p>
          )}
          <footer>
            <span>采用后更新排版与色彩规范。</span>
            <button className="button" onClick={() => setDraft(null)}>
              取消
            </button>
            <button
              className="button primary"
              disabled={draftOutdated}
              onClick={() => {
                onChange({
                  brandGuidance: {
                    ...guidance,
                    layout: draft.layout,
                    colors: draft.colors,
                  },
                  brandDocuments: draft.documents,
                  brandSummary: {
                    modelId: draft.modelId,
                    generatedAt: draft.generatedAt,
                    sourceDocumentIds: draft.sourceDocumentIds,
                    warnings: draft.warnings,
                  },
                });
                setDraft(null);
                onNotify("AI 总结已写入排版与色彩规范，可继续编辑。");
              }}
            >
              采用结论
            </button>
          </footer>
        </section>
      )}
      <div className="bl-section-heading">
        <h2>品牌资源</h2>
        <p>上传原始字体包和标志文件，应用到项目后一起使用。</p>
      </div>
      <div className="bl-upload-grid">
        <LocalFiles
          documents={brand.brandFontDocuments || []}
          scopeKey={`${brand.id}:fonts`}
          onDocumentsChange={(brandFontDocuments) =>
            onChange({ brandFontDocuments })
          }
          onNotify={onNotify}
          title="字体包文件"
          description="TTF、OTF、TTC、WOFF / WOFF2，或 ZIP、RAR、7Z 字体包。字体使用规则写在排版与留白中。"
          accept=".ttf,.otf,.ttc,.woff,.woff2,.zip,.rar,.7z"
          compact
        />
        <LocalFiles
          documents={brand.brandLogoDocuments || []}
          scopeKey={`${brand.id}:logos`}
          onDocumentsChange={(brandLogoDocuments) =>
            onChange({ brandLogoDocuments })
          }
          onNotify={onNotify}
          title="图标与标志文件"
          description="上传 AI、JPG、PNG、SVG、ICO / ICON 原文件。安全距离和使用规范写在排版与留白中。"
          accept=".ai,.jpg,.jpeg,.png,.svg,.ico,.icon"
          compact
        />
      </div>
      <div className="bl-section-heading">
        <h2>设计规范</h2>
        <p>
          {brand.brandSummary
            ? `根据品牌手册整理 · ${new Date(brand.brandSummary.generatedAt).toLocaleString("zh-CN")}`
            : "读取品牌手册后采用 AI 总结，也可以补充编辑。"}
          {summaryOutdated && " · 手册已变更，建议重新总结。"}
        </p>
      </div>
      <div className="bl-guidance-grid">
        {[
          {
            key: "layout" as const,
            title: "排版与留白",
            icon: Grid2X2,
            hint: "手册中的字体与文字规范、图文比例、对齐、边距、标志安全距离…",
          },
          {
            key: "colors" as const,
            title: "色彩与背景",
            icon: Palette,
            hint: "手册中的主色与辅助色、精确色值、背景使用规则、禁用色…",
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
      {!!brand.brandSummary?.warnings.length && (
        <details className="bl-saved-warnings">
          <summary>上次文档读取说明</summary>
          <ul>
            {brand.brandSummary.warnings.map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      <label className="bl-additional">
        <span>其他品牌说明与产品保护要求</span>
        <textarea
          value={brand.brandRules}
          onChange={(event) => onChange({ brandRules: event.target.value })}
          placeholder="补充产品结构、材质、品牌标识、图内措辞、不可修改项等要求…"
        />
      </label>
    </div>
  );
}
