import { useEffect, useRef, useState } from "react";
import { browserRedesignEnabled } from '../browserAppearance';
import {
  applyBrand,
  brandFields,
  createBrand,
  editableBrandGuidance,
  brandVersion,
  brandProjectFingerprint,
  previewBrandApplication,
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
  Pencil,
  ChevronRight,
  Plus,
  Sparkles,
} from "lucide-react";
import type { BrandProfile, ModelConfig, Project, StudioState } from "../types";
import { supportsModelTask } from "../modelCapabilities";
import { readLocalFile } from "../localLibrary";
import {
  summarizeBrandDocuments,
  adoptBrandSummary,
  type BrandSummaryDraft,
} from "../brandSummary";
import LocalFiles from "./LocalFiles";
import BrandRuleSources from "./BrandRuleSources";
import { brandSummaryOutdated, mergeBrandManuals } from "../brandProvenance";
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
  const [detailId, setDetailId] = useState<string | null>(() => browserRedesignEnabled ? state.brands?.find(brand => !brand.archivedAt && brand.id === state.activeBrandId)?.id || state.brands?.find(brand => !brand.archivedAt)?.id || null : null);
  const [editing, setEditing] = useState(!browserRedesignEnabled);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [impact, setImpact] = useState<ReturnType<typeof previewBrandApplication> | null>(null);
  const brands = (state.brands || []).filter((brand) =>
    showArchived ? !!brand.archivedAt : !brand.archivedAt,
  );
  const selected = state.brands?.find((brand) => brand.id === detailId);
  const open = (id: string) => {
    setImpact(null);
    setCreating(false);
    setDetailId(id);
    setEditing(!browserRedesignEnabled);
    onUpdate((previous) => ({ ...previous, activeBrandId: id }));
  };
  const add = (source?: Project | BrandProfile) => {
    if (!source && !newName.trim()) {
      setCreating(true);
      return;
    }
    const profile = {
      ...createBrand(source ? undefined : newName.trim()),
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
    setCreating(false);
    setNewName("");
    setDetailId(browserRedesignEnabled ? profile.id : null);
    setEditing(browserRedesignEnabled);
    onNotify(source ? "品牌副本已保存，可从品牌列表继续管理。" : "品牌已创建，可从列表进入管理。");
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
  const backToLibrary = () => { setDetailId(null); setImpact(null); };
  const impactOutdated = !!impact && (!selected || !project ||
    impact.brandId !== selected.id || impact.brandVersion !== brandVersion(selected) ||
    impact.projectId !== project.id || impact.projectFingerprint !== brandProjectFingerprint(project));
  return (
    <div className={`bl-page ${browserRedesignEnabled && selected ? 'browser-brand-layout' : ''}`}>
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
        <h1>{browserRedesignEnabled ? '品牌规范' : selected ? selected.brand || "未命名品牌" : "产品规范"}</h1>
        <p>
          {selected
            ? "品牌文件与设计规范独立保存，随时应用到创作项目。"
            : "每个品牌都有独立的手册、字体包、标志和设计规范。"}
        </p>
      </header>
      {browserRedesignEnabled && selected && <nav className="browser-brand-nav" aria-label="品牌列表">
        {brands.map(brand => <button key={brand.id} aria-current={brand.id === selected.id ? 'page' : undefined} onClick={() => open(brand.id)}><b>{brand.brand.slice(0,1) || 'B'}.</b><span><strong>{brand.brand}</strong><small>v{brandVersion(brand)} · 品牌规范</small></span></button>)}
        <button onClick={() => { backToLibrary(); setCreating(true); }}><Plus size={20}/><span><strong>添加品牌规范</strong><small>整理你的品牌资料</small></span></button>
      </nav>}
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
            <button className="button primary" onClick={() => setCreating(true)}>
              <Plus size={15} />
              新建品牌
            </button>
          </div>
          {creating && <form className="bl-create-form" onSubmit={event => { event.preventDefault(); if (newName.trim()) add(); }}>
            <label htmlFor="bl-new-name">新建独立品牌</label>
            <input id="bl-new-name" autoFocus value={newName} onChange={event => setNewName(event.target.value)} placeholder="品牌名称" maxLength={160} />
            <button className="button primary" type="submit" disabled={!newName.trim()}>完成创建</button>
            <button className="button" type="button" onClick={() => { setCreating(false); setNewName(""); }}>取消</button>
          </form>}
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
                      v{brandVersion(brand)} · {" "}
                      {brand.archivedAt
                        ? "已归档"
                        : brand.brandSummary
                          ? brandSummaryOutdated(brand.brandDocuments || [], brand.brandSummary) ? "手册已更新 · 总结待核对" : "已整理品牌规范"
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
                <button className="button primary" onClick={() => setCreating(true)}>
                  <Plus size={14} />
                  新建品牌
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="bl-detail-body">
          {browserRedesignEnabled && !editing && <BrowserBrandOverview brand={selected} projects={state.projects} onEdit={() => setEditing(true)}/>}
          <div className="bl-detail-actions">
            <span>
              {selected.archivedAt
                ? "此品牌已归档，恢复后可编辑和应用。"
                : `v${brandVersion(selected)} · 更改自动保存在本机`}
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
            <button className="button primary" onClick={browserRedesignEnabled && editing ? () => setEditing(false) : backToLibrary}>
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
                  {project.brandProfileVersion ? ` · v${project.brandProfileVersion}` : ""}
                  。项目使用固定规范副本。
                </span>
              </div>
              <button
                className="button primary"
                disabled={!!selected.archivedAt}
                onClick={() => setImpact(previewBrandApplication(selected, project))}
              >
                预览应用影响
              </button>
            </div>
          )}
          {impact && selected && project && <section className="bl-impact" aria-label="品牌应用影响预览">
            <h2>应用前确认影响 · {project.name}</h2>
            <p>当前：{project.brand || "未设置品牌"}{project.brandProfileVersion ? ` v${project.brandProfileVersion}` : ""} → {selected.brand} v{impact.brandVersion}</p>
            <div className="bl-impact-sections">
              {impact.sections.map(section => <details key={section.key} open={section.changed}>
                <summary>{section.title}<span>{section.changed ? "将更新" : "内容不变"}</span></summary>
                <div className="bl-impact-comparison"><div><small>当前项目</small><p>{section.before || "未设置"}</p></div><div><small>拟应用的品牌版本</small><p>{section.after || "未设置"}</p></div></div>
              </details>)}
            </div>
            <p>仅更新「{project.name}」的规范副本。已有图片、任务记录和已交付文件保留；正在执行的任务不会自动重启。</p>
            <p>其他 {state.projects.filter(item => item.id !== project.id && item.brandProfileId === selected.id && !item.deletedAt).length} 个引用此品牌的项目继续使用各自版本。</p>
            {brandSummaryOutdated(selected.brandDocuments || [], selected.brandSummary) && <p className="bl-error">品牌手册已更新，当前总结尚未重新核对；继续应用将保留这份待核对总结和现有规范。</p>}
            {impactOutdated && <p className="bl-error" role="status">品牌或项目规范已变化，请重新预览最新差异。</p>}
            <footer>
              <button className="button" onClick={() => setImpact(null)}>暂用当前版本</button>
              {impactOutdated ? <button className="button primary" onClick={() => setImpact(previewBrandApplication(selected, project))}>刷新预览</button> : <button className="button primary" disabled={!!selected.archivedAt} onClick={() => {
                onUpdate(previous => applyBrand(previous, selected.id, project.id, impact));
                onNotify(`品牌 ${selected.brand} v${impact.brandVersion} 已应用到当前项目，其他项目保留原版本。`);
                setImpact(null);
              }}>确认应用到当前项目</button>}
            </footer>
          </section>}
          {(!browserRedesignEnabled || editing) && <fieldset
            className="bl-editor-fieldset"
            disabled={!!selected.archivedAt}
          >
            <BrandEditor
              key={selected.id}
              brand={selected}
              project={project}
              models={state.models}
              onChange={change}
              onNotify={onNotify}
            />
          </fieldset>}
          <div className="bl-bottom-actions">
            <button className="button" onClick={backToLibrary}>
              <ArrowLeft size={14} />
              返回全部品牌
            </button>
            <button className="button primary" onClick={browserRedesignEnabled && editing ? () => setEditing(false) : backToLibrary}>
              完成
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BrowserBrandOverview({brand, projects, onEdit}: {brand: BrandProfile; projects: Project[]; onEdit: () => void}) {
  const related = projects.find(project => !project.deletedAt && project.brandProfileId === brand.id);
  const cover = related?.assets.find(asset => !asset.deletedAt && !asset.archivedAt && asset.width > asset.height);
  const colors = [...new Set(brand.brandGuidance?.colors.match(/#[0-9a-f]{6}\b/gi) || [])].slice(0, 8);
  const guidance = editableBrandGuidance(brand);
  return <section className="browser-brand-overview" aria-label="品牌规范概览">
    <div className={`browser-brand-hero ${cover ? 'has-image' : ''}`}>{cover && <img src={cover.url} alt=""/>}<div><h2>{brand.brand}</h2><span>品牌与视觉规范</span></div></div>
    <header><div><h2>{brand.brand} 品牌规范</h2><p>当前版本 · v{brandVersion(brand)}</p></div><button className="button secondary" onClick={onEdit}><Pencil size={17}/>编辑规范</button></header>
    <div className="browser-brand-columns"><section><h3>品牌色彩</h3>{colors.length ? <div className="browser-brand-swatches">{colors.map(color => <span key={color} title={color} style={{background:color}}/>)}</div> : <p>尚未设置品牌色彩。</p>}
      <h3>品牌表达</h3><p>{brand.brandRules || '在品牌规范中补充品牌表达与产品要求。'}</p>
    </section><section><h3>视觉规则</h3>{([{key:'layout',label:'排版与留白'},{key:'colors',label:'色彩与背景'}] as const).map(rule => <details key={rule.key}><summary>{rule.label}<ChevronRight size={15}/></summary><p>{guidance[rule.key] || '尚未填写。'}</p></details>)}
      <button className="browser-brand-resources" onClick={onEdit}>品牌文件与资源<ChevronRight size={15}/></button>
      <p>{brand.brandDocuments?.length || 0} 份手册 · {brand.brandFontDocuments?.length || 0} 份字体 · {brand.brandLogoDocuments?.length || 0} 份标志</p>
    </section></div>
  </section>;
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
  project,
  models,
  onChange,
  onNotify,
}: {
  brand: BrandProfile;
  project?: Project;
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
  const [adoptSections, setAdoptSections] = useState({ layout: true, colors: true });
  const latestBrand = useRef(brand);
  latestBrand.current = brand;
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
        undefined,
        project,
      );
      if (!controller.signal.aborted) {
        setDraft(result);
        setAdoptSections({ layout: !latestBrand.current.brandRuleRevisions?.layout, colors: !latestBrand.current.brandRuleRevisions?.colors });
      }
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
  const draftOutdated = brandSummaryOutdated(brand.brandDocuments || [], draft);
  const summaryOutdated = brandSummaryOutdated(brand.brandDocuments || [], brand.brandSummary);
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
        onRegister={(current, document) => mergeBrandManuals(current, [document])}
        onNotify={onNotify}
        title="品牌规范文档"
        description="上传 PDF / PPT 品牌手册。同路径同名文件重新上传会更新原件引用；旧版本原件与项目副本保留。"
        accept=".pdf,.ppt,.pptx,.txt,.md"
      />
      {summaryOutdated && <p className="bl-stale" role="status">规范总结待核对：手册已变更，或旧总结未记录文件版本。已有结论与用户修订保留，重新读取后可预览采用。</p>}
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
            {(["layout", "colors"] as const).map(section => <div key={section}>
              <h4>{section === "layout" ? "排版与留白" : "色彩与背景"}</h4>
              <BrandRuleSources rules={draft.rules} section={section} onNotify={onNotify} />
              <details className="bl-current-guidance"><summary>当前规范{brand.brandRuleRevisions?.[section] ? " · 含用户修订" : ""}</summary><p>{guidance[section] || "尚未设置"}</p></details>
              <label className="bl-adopt-choice"><input type="checkbox" checked={adoptSections[section]} onChange={event => setAdoptSections(previous => ({ ...previous, [section]: event.target.checked }))} />采用此项结论替换当前规范</label>
              {!adoptSections[section] && <span className="bl-note">保留当前内容及其原有出处与修订记录。</span>}
            </div>)}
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
            <span>只替换已勾选的规范。出处与原文件版本一并保存。</span>
            <button className="button" onClick={() => setDraft(null)}>
              取消
            </button>
            <button
              className="button primary"
              disabled={draftOutdated || (!adoptSections.layout && !adoptSections.colors)}
              onClick={() => {
                onChange(adoptBrandSummary(brand, draft, adoptSections));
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
          description="TTF、OTF、TTC、WOFF / WOFF2、ZIP 字体包。原文件完整保留，字体使用规则写在排版与留白中。"
          accept=".ttf,.otf,.ttc,.woff,.woff2,.zip"
          compact
        />
        <LocalFiles
          documents={brand.brandLogoDocuments || []}
          scopeKey={`${brand.id}:logos`}
          onDocumentsChange={(brandLogoDocuments) =>
            onChange({ brandLogoDocuments })
          }
          onNotify={onNotify}
          title="Logo 与标志文件"
          uploadLabel="上传 Logo"
          description="上传 AI、JPG、PNG、SVG、ICO / ICON 原文件。安全距离和使用规范写在排版与留白中。"
          accept=".ai,.jpg,.jpeg,.png,.webp,.svg,.pdf,.ico,.icon"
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
          <div className="bl-guidance" key={key}>
            <span>
              <Icon size={17} />
              {title}
              {brand.brandRuleRevisions?.[key] && <small className="bl-origin bl-origin-user">用户修订</small>}
            </span>
            <textarea
              aria-label={title}
              value={guidance[key]}
              onChange={(event) => {
                if (draft) setAdoptSections(previous => ({ ...previous, [key]: false }));
                onChange({
                  brandGuidance: { ...guidance, [key]: event.target.value },
                  brandRuleRevisions: { ...brand.brandRuleRevisions, [key]: { text: event.target.value, updatedAt: new Date().toISOString() } },
                });
              }}
              placeholder={hint}
            />
            {!!brand.brandSummary?.rules?.some(rule => rule.section === key) && <details className="bl-adopted-sources"><summary>已采用的文档要求与 AI 解释{brandSummaryOutdated(brand.brandDocuments || [], brand.brandSummary, key) ? " · 来源待核对" : ""}</summary>{brand.brandSummary.sectionSources?.[key] && <p className="bl-note">此项读取时间：{new Date(brand.brandSummary.sectionSources[key]!.generatedAt).toLocaleString("zh-CN")}</p>}<BrandRuleSources rules={brand.brandSummary.rules} section={key} onNotify={onNotify} /></details>}
            {brand.brandSummary && !brand.brandSummary.rules && <p className="bl-note bl-legacy">旧总结未保存逐条出处，请重新读取后核对。</p>}
          </div>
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
