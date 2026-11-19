import { activeAssets } from "../lifecycle";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCheck,
  FileText,
  LoaderCircle,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Asset, DocumentAsset, Project, Requirement } from "../types";
import { now, resolveSize, uid } from "../utils";
import { AUTO_SIZE_RULE, imageResolution } from '../imageSizing';
import "./QuickDetail.css";
import { importLocalDocuments, readLocalFile } from '../localLibrary';
import { readDocumentContent } from '../documentReading';
import { draftRequirements, mergeRequirements, type RequirementSplit } from '../requirementDraft';
import { projectMaterialDocuments } from '../projectMaterials';
import { productionWorks, productionPrompt } from '../productionPlan';

const DRAFT_TYPE = "application/vnd.twinstars.quick-detail+json";
const LANGUAGES = [
  "简体中文",
  "繁體中文",
  "English",
  "日本語",
  "Deutsch",
  "Français",
  "Español",
  "한국어",
];
const RESOLUTIONS = ["1K", "2K", "4K", "原始尺寸"];
const PRESETS = ["1200 × 1200", "1200 × 1600", "1600 × 900", "1080 × 1920"];
type InputDraft = {
  text: string;
  parsedText: string;
  source: string;
  resolution: string;
  language: string;
  sourceId: string;
  splitMode: string;
};

function readDraft(project: Project): InputDraft {
  const latest = [...project.documents]
    .reverse()
    .find((doc) => doc.type !== DRAFT_TYPE);
  const input: InputDraft = {
    text: latest?.content || "",
    parsedText: latest?.content || "",
    source: latest?.name || "",
    resolution: project.requirements[0]?.resolution || "2K",
    language: project.language,
    sourceId: latest?.id || '',
    splitMode: 'document',
  };
  const stored = project.documents.find((doc) => doc.type === DRAFT_TYPE);
  if (stored?.content) {
    try {
      const parsed: unknown = JSON.parse(stored.content);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const key of [
          "text",
          "parsedText",
          "source",
          "resolution",
          "language",
          "sourceId",
          "splitMode",
        ] as const) {
          const value = (parsed as Record<string, unknown>)[key];
          if (typeof value === "string") input[key] = value;
        }
      }
    } catch {
      /* Invalid draft content does not prevent opening the project. */
    }
  }
  return input;
}

function manualDimensions(size: string) {
  const match = size.match(
    /^\s*(-?\d+(?:\.\d*)?)\s*[×xX]\s*(-?\d+(?:\.\d*)?)\s*$/,
  );
  return match
    ? { width: Number(match[1]), height: Number(match[2]) }
    : { width: 0, height: 0 };
}

export default function QuickDetail({
  project,
  onChange,
  onClose,
  onNotify,
  onPlanReady,
}: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onClose: () => void;
  onNotify: (text: string) => void;
  onPlanReady?: () => void;
}) {
  const [initial] = useState(() => readDraft(project));
  const [step, setStep] = useState(1);
  const [rows, setRows] = useState<Requirement[]>(() =>
    project.requirements.map((row) => ({
      ...row,
      resolution: row.resolution || initial.resolution,
      language: row.language || initial.language,
    })),
  );
  const [platform, setPlatform] = useState(project.platform);
  const [brand, setBrand] = useState(project.brand);
  const [source, setSource] = useState(initial.source);
  const [text, setText] = useState(initial.text);
  const [parsedText, setParsedText] = useState(initial.parsedText);
  const [resolution, setResolution] = useState(initial.resolution);
  const [language, setLanguage] = useState(initial.language);
  const [reading, setReading] = useState(false);
  const [splitMode, setSplitMode] = useState<RequirementSplit>(initial.splitMode === 'lines' ? 'lines' : 'document');
  const [sourceId, setSourceId] = useState(initial.sourceId);
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [previousPlan, setPreviousPlan] = useState<{
    rows: Requirement[];
    parsedText: string;
  } | null>(null);
  const openedProjectId = useRef(project.id);
  const projectRef = useRef(project);
  const changeRef = useRef(onChange);
  const closeRef = useRef(onClose);
  const documentsRef = useRef(project.documents);
  const externalDocuments = useRef(project.documents);
  if (externalDocuments.current !== project.documents) { externalDocuments.current = project.documents; documentsRef.current = project.documents; }
  const draftId = useRef(
    project.documents.find((doc) => doc.type === DRAFT_TYPE)?.id ||
      uid("detail-draft"),
  );
  const mounted = useRef(true);
  const dialogRef = useRef<HTMLElement>(null);
  const persistRef = useRef<() => void>(() => {});
  if (project.id === openedProjectId.current) {
    projectRef.current = project;
    changeRef.current = onChange;
  }
  closeRef.current = onClose;

  const tell = (message: string) => {
    setNotice(message);
    onNotify(message);
  };
  const draftPatch = (): Partial<Project> => {
    const content = JSON.stringify({
      text,
      parsedText,
      source,
      resolution,
      language,
      sourceId,
      splitMode,
    } satisfies InputDraft);
    const draft: DocumentAsset = {
      id: draftId.current,
      name: "一键详情 · 编辑草稿.json",
      type: DRAFT_TYPE,
      content,
      size: new Blob([content]).size,
      status: "parsed",
    };
    const documents = [
      ...documentsRef.current.filter((doc) => doc.type !== DRAFT_TYPE),
      draft,
    ];
    documentsRef.current = documents;
    return { requirements: rows, documents, platform, brand, language };
  };
  persistRef.current = () => changeRef.current(draftPatch());
  useEffect(() => {
    persistRef.current();
  }, [rows, platform, brand, source, text, parsedText, resolution, language, sourceId, splitMode]);
  useEffect(() => {
    mounted.current = true;
    const previousFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        persistRef.current();
        closeRef.current();
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]')].filter(element => element.getClientRects().length);
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", escape);
    return () => {
      mounted.current = false;
      window.removeEventListener("keydown", escape);
      previousFocus?.focus();
    };
  }, []);
  useEffect(() => {
    if (project.id !== openedProjectId.current) closeRef.current();
  }, [project.id]);

  const close = () => {
    persistRef.current();
    onClose();
  };
  const update = (id: string, patch: Partial<Requirement>) =>
    setRows((current) =>
      current.map((row) =>
        row.id === id
          ? {
              ...row,
              ...patch,
              ...("confirmed" in patch ? {} : { confirmed: false }),
            }
          : row,
      ),
    );
  const product =
    activeAssets(projectRef.current).find(
      (asset) => asset.status === "source",
    ) || activeAssets(projectRef.current)[0];
  const defaults = {
    width: projectRef.current.defaultWidth,
    height: projectRef.current.defaultHeight,
  };
  const targetSize = (row: Requirement) => {
    const manual = manualDimensions(row.size);
    const result = resolveSize(
      `${row.description}\n${row.copy}`,
      row.size === "auto" ? "auto" : "manual",
      manual.width,
      manual.height,
      product,
      defaults,
      imageResolution(row.resolution || resolution),
    );
    return {
      ...result,
      conflict:
        result.conflict ||
        !Number.isInteger(result.width) ||
        !Number.isInteger(result.height),
    };
  };
  const rowError = (row: Requirement) =>
    !row.title.trim()
      ? "请填写图片标题"
      : !row.description.trim()
        ? "请补充视觉策划"
        : targetSize(row).conflict
          ? "尺寸无效或存在冲突，请修改提示词或选择手动尺寸"
          : "";
  const invalidCount = rows.filter((row) => rowError(row)).length;
  const sourceChanged = rows.length > 0 && text.trim() !== parsedText.trim();

  const selectDocument = (document: DocumentAsset) => {
    setSourceId(document.id); setSource(document.name); setSplitMode('document');
    setText(document.content || '');
    if (document.reading?.error) tell(document.reading.error);
  };
  const readDocument = async (file: File) => {
    setReading(true);
    try {
      const result = await importLocalDocuments([file]);
      if (!mounted.current) return;
      documentsRef.current = [...projectRef.current.documents, ...result.documents.map(doc => ({ ...doc, materialRole: 'requirements' as const }))];
      changeRef.current({ documents: documentsRef.current });
      if (result.documents[0]) selectDocument(result.documents[0]);
      tell(result.warnings.join('；') || '原件与正文已保存到项目资料。请预览并整理图位。');
    } catch {
      tell("文档读取失败，请重试；现有草稿保持不变。");
    } finally {
      if (mounted.current) setReading(false);
    }
  };

  const parseText = (replace = false) => {
    if (rows.length && !replace) {
      persistRef.current();
      setStep(2);
      return;
    }
    if (!text.trim()) {
      tell("请先粘贴或导入图需；现有策划已保留。");
      return;
    }
    let draft: Requirement[];
    try { draft = draftRequirements(text, { mode: splitMode, language, resolution, document: projectMaterialDocuments(projectRef.current).find(doc => doc.id === sourceId) }); }
    catch (error) { tell((error as Error).message); return; }
    if (replace) setPreviousPlan({ rows, parsedText });
    setRows(draft);
    setParsedText(text);
    setStep(2);
    tell(
      replace
        ? `已重新整理 ${draft.length} 个图位。原策划可撤销恢复，请重新确认。`
        : `已整理 ${draft.length} 个图位草案；请拆分或合并，再核对文案与构图。`,
    );
  };
  const confirmAll = () => {
    if (invalidCount) {
      tell(`还有 ${invalidCount} 张策划存在空白或尺寸冲突，请先修正。`);
      return;
    }
    setRows((current) => current.map((row) => ({ ...row, confirmed: true })));
  };
  const generate = () => {
    if (!rows.length || rows.some((row) => !row.confirmed || rowError(row))) {
      tell("请先完成有效的逐图策划并全部确认。");
      return;
    }
    const current = projectRef.current;
    const savedDraft = draftPatch();
    const groupId = uid("group");
    const sources = product
      ? current.nodes.filter(
          (n) =>
            n.data.assetId === product.id &&
            n.data.url === product.url &&
            !n.data.demo,
        )
      : [];
    const sourceId = product ? sources[0]?.id || uid("source") : undefined;
    const sourceNodes: Project["nodes"] =
      product && !sources.length
        ? [
            {
              id: sourceId!,
              type: "studio",
              position: { x: 80, y: 420 },
              data: {
                kind: "image",
                label: product.name,
                url: product.url,
                assetId: product.id,
                width: product.width,
                height: product.height,
              },
            },
          ]
        : [];
    const works = productionWorks({ ...current, requirements: rows, language }).filter(work => !work.blocked.length);
    if (!works.length) { tell('所有图位仍有缺口。请在作品页补齐后再创建节点。'); return; }
    const nodes: Project["nodes"] = works.map((work, index) => {
      const row = work.requirement;
      const target = targetSize(row);
      return {
        id: uid("node"),
        type: "studio",
        parentId: groupId,
        extent: "parent",
        position: {
          x: 36 + (index % 4) * 340,
          y: 75 + Math.floor(index / 4) * 430,
        },
        data: {
          productionBinding: { key: work.key, specification: work.specification },
          kind: "generate",
          operation: "generate",
          label: row.title,
          width: target.width,
          height: target.height,
          outputSizeMode: row.size === 'auto' ? 'auto' : 'custom',
          count: 1,
          resolution: row.resolution || resolution,
          language: work.languages.join('、'),
          prompt: [
            "平台：" + platform,
            "品牌：" + brand,
            "品牌规范：" + current.brandRules,
            "视觉要求：" + productionPrompt(work),
            "图内文案：" + (work.copy || "无"),
            "输出语言：" + work.languages.join('、'),
          ].join("\n"),
          status: "待执行",
        },
      };
    });
    changeRef.current({
      ...savedDraft,
      nodes: [
        ...current.nodes,
        ...sourceNodes,
        {
          id: groupId,
          type: "group",
          position: { x: 80, y: 800 },
          style: {
            width: Math.max(650, Math.min(4, nodes.length) * 340 + 60),
            height: 110 + Math.ceil(nodes.length / 4) * 430,
            borderRadius: 16,
          },
          data: { kind: "group", label: "详情页 · " + (brand || current.name) },
        },
        ...nodes,
      ],
      edges: [
        ...current.edges,
        ...(sourceId
          ? nodes.map((n) => ({
              id: uid("edge"),
              source: sourceId,
              target: n.id,
            }))
          : []),
      ],
    });
    onNotify(
      "已创建 " +
        nodes.length +
        " 个生图节点。检查项目成员与参数后，点击节点运行生成。",
    );
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="modal detail-modal quick-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-label="一键详情"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-heading">
          <div>
            <h2>整理图需</h2>
          </div>
          <button
            className="icon-button"
            title="保存草稿并关闭"
            aria-label="保存草稿并关闭一键详情"
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>
        <div className="detail-progress">
          <span className={step === 1 ? "active" : ""}>
            <b>1</b>导入图需
          </span>
          <i />
          <span className={step === 2 ? "active" : ""}>
            <b>2</b>逐图策划
          </span>
          <i />
          <span>
            <b>3</b>{onPlanReady ? '进入作品清单' : '创建生图节点'}
          </span>
          <small className="badge">逐图策划</small>
        </div>
        {notice && (
          <div className="qd-notice" role="status">
            <AlertCircle size={15} />
            <span>{notice}</span>
            <button
              className="icon-button"
              aria-label="关闭提示"
              onClick={() => setNotice("")}
            >
              <X size={13} />
            </button>
          </div>
        )}
        {previousPlan && (
          <div className="qd-reparse-undo">
            <span>重新解析前的策划仍可恢复。</span>
            <button
              className="button secondary"
              onClick={() => {
                setRows(previousPlan.rows);
                setParsedText(previousPlan.parsedText);
                setPreviousPlan(null);
                tell("已恢复重新解析前的策划与确认状态。当前原文仍完整保留。");
              }}
            >
              <RotateCcw size={13} />
              撤销重新解析
            </button>
          </div>
        )}
        {step === 1 ? (
          <div className="detail-intake">
            <div>
              <label className={`detail-upload ${reading ? "qd-reading" : ""}`}>
                {reading ? (
                  <LoaderCircle size={25} className="spin" />
                ) : (
                  <Upload size={25} />
                )}
                <b>{reading ? "正在读取文档…" : "导入你的图需文档"}</b>
                <span>TXT / MD / PDF / Word / Excel / XMind</span>
                <small>原件保存在项目资料；桌面版读取正文与嵌图</small>
                <input
                  hidden
                  disabled={reading}
                  type="file"
                  accept=".txt,.md,.pdf,.docx,.xlsx,.xmind"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void readDocument(file);
                    event.target.value = "";
                  }}
                />
              </label>
              <label className="field">选用项目图需
                <select aria-label="选用项目图需" value={sourceId} onChange={event => { const doc = projectMaterialDocuments(project).find(item => item.id === event.target.value); if (doc) selectDocument(doc); }}>
                  <option value="">选择已有文档</option>
                  {projectMaterialDocuments(project).filter(doc => doc.type !== DRAFT_TYPE).map(doc => <option key={doc.id} value={doc.id}>{doc.name}{doc.content?.trim() ? ' · 已读取' : ' · 待读取'}</option>)}
                </select>
              </label>
              {sourceId && (() => { const doc = projectMaterialDocuments(project).find(item => item.id === sourceId); return doc && <>
                {doc.storageKey && (!doc.content || doc.reading?.state !== 'ready') && <button className="button secondary" disabled={reading} onClick={async () => {
                  setReading(true);
                  try { const blob = await readLocalFile(doc.storageKey!); if (!blob) throw new Error('原文件未找到，请重新导入'); const result = await readDocumentContent(doc, blob); if (!mounted.current) return; const changes: Partial<Project> = {}; for (const key of ['documents', 'brandDocuments', 'researchDocuments', 'brandFontDocuments', 'brandLogoDocuments'] as const) { if (projectRef.current[key]?.some(item => item.id === doc.id)) changes[key] = projectRef.current[key]!.map(item => item.id === doc.id ? result : item); } if (changes.documents) documentsRef.current = changes.documents; changeRef.current(changes); selectDocument(result); }
                  catch (error) { tell((error as Error).message); } finally { if (mounted.current) setReading(false); }
                }}>重新读取原件</button>}
                {!!doc.reading?.locations.length && <details><summary>工作表 / 原文位置 · {doc.reading.locations.length} 处</summary><div className="qd-source-preview">{doc.reading.locations.map((location, index) => <p key={index}><b>{location.label}</b><br/>{location.text}</p>)}</div></details>}
                {!!doc.reading?.images?.length && <details><summary>嵌图预览 · {doc.reading.images.length} 张</summary>{doc.reading.images.map((image, index) => <figure key={index}><img style={{ maxWidth: '100%', maxHeight: 180 }} src={image.source} alt={image.name}/><figcaption>{image.name}</figcaption></figure>)}</details>}
              </>; })()}
              {source && (
                <div className="detail-source">
                  <FileText size={17} />
                  {source}
                </div>
              )}
              <div className="qd-autosave">
                <Save size={14} />
                <span>原文与策划随项目自动保存，关闭后可继续编辑。</span>
              </div>
            </div>
            <div>
              <label className="field">
                或直接粘贴需求
                <textarea
                  placeholder="粘贴需求原文；多段可以描述同一张图。用“图1”“图2”等标题区分图位。"
                  rows={6}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </label>
              <label className="field">整理方式<select value={splitMode} onChange={event => setSplitMode(event.target.value as RequirementSplit)}><option value="document">文档草案：按明确图位标题分组</option><option value="lines">显式清单：每个非空行一张图</option></select></label>
              <p className="qd-parse-note">未标明图位的连续文字先保留为一份草案。下一步可新增、合并和逐张确认。</p>
              {rows.length > 0 && (
                <div
                  className={`qd-source-status ${sourceChanged ? "is-changed" : ""}`}
                >
                  <div>
                    <strong>
                      {sourceChanged
                        ? "原文有改动，现有策划保持不变"
                        : `已保存 ${rows.length} 张策划`}
                    </strong>
                    <p>
                      继续下一步会保留逐图修改。重新解析将替换当前策划并重置确认，可撤销。
                    </p>
                  </div>
                  <button
                    className="button secondary"
                    disabled={!text.trim() || reading}
                    onClick={() => parseText(true)}
                  >
                    <RotateCcw size={13} />
                    重新解析并替换策划
                  </button>
                </div>
              )}
              <div className="two-fields">
                <label className="field">
                  销售平台
                  <select
                    value={platform}
                    onChange={(event) => setPlatform(event.target.value)}
                  >
                    {Array.from(
                      new Set([
                        platform,
                        "天猫",
                        "淘宝",
                        "京东",
                        "Amazon",
                        "抖音电商",
                        "独立站",
                      ]),
                    ).map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  品牌
                  <input
                    value={brand}
                    onChange={(event) => setBrand(event.target.value)}
                  />
                </label>
              </div>
              <div className="two-fields">
                <label className="field">
                  整套分辨率
                  <select
                    value={resolution}
                    onChange={(event) => {
                      const value = event.target.value;
                      setResolution(value);
                      setRows((current) =>
                        current.map((row) => ({
                          ...row,
                          resolution: value,
                          confirmed: false,
                        })),
                      );
                    }}
                  >
                    {Array.from(new Set([...RESOLUTIONS, resolution])).map(
                      (item) => (
                        <option key={item}>{item}</option>
                      ),
                    )}
                  </select>
                </label>
                <label className="field">
                  整套图内语种
                  <select
                    value={language}
                    onChange={(event) => {
                      const value = event.target.value;
                      setLanguage(value);
                      setRows((current) =>
                        current.map((row) => ({
                          ...row,
                          language: value,
                          confirmed: false,
                        })),
                      );
                    }}
                  >
                    {Array.from(new Set([...LANGUAGES, language])).map(
                      (item) => (
                        <option key={item}>{item}</option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              <p className="qd-parse-note">
                修改整套参数会应用到所有图片并重置确认，下一步可逐张覆盖。使用当前项目品牌规范与产品参考。
              </p>
            </div>
          </div>
        ) : (
          <div className="detail-plan">
            <div className="detail-plan-toolbar">
              <span>
                {rows.length} 张图片 ·{" "}
                {rows.filter((row) => row.confirmed).length} 张已确认
                {invalidCount > 0 && ` · ${invalidCount} 张需修正`}
              </span>
              <button className="button secondary" disabled={selectedRows.length < 2} onClick={() => { setPreviousPlan({ rows, parsedText }); setRows(mergeRequirements(rows, selectedRows)); setSelectedRows([]); }}>合并选中图位</button>
              <button className="button secondary" onClick={confirmAll}>
                <CheckCheck size={15} />
                确认全部当前策划
              </button>
            </div>
            {sourceChanged && (
              <div className="qd-plan-source-note">
                <AlertCircle size={14} />
                原文已修改。当前使用保留的逐图策划；返回上一步可明确重新解析。
              </div>
            )}
            <div className="qd-output-note">
              <strong>{onPlanReady ? '先核对范围，再制作候选' : '生成节点与原图分开保存'}</strong>
              <span>
                {onPlanReady ? '保存后展开颜色与语言变体。每个图位保留候选和审批记录；确认清单不会调用模型。' : '确认策划后创建生图节点，保留参考图。图片在运行节点并收到模型结果后保存。'}
              </span>
            </div>
            {rows.map((row, index) => {
              const target = targetSize(row);
              const manual = manualDimensions(row.size);
              const isAuto = row.size === "auto";
              const error = rowError(row);
              return (
                <div
                  className={`detail-plan-row ${row.confirmed ? "confirmed" : ""}`}
                  key={row.id}
                >
                  <div className="detail-row-index">
                    <input type="checkbox" aria-label={`选择第${index + 1}张策划`} checked={selectedRows.includes(row.id)} onChange={event => setSelectedRows(ids => event.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id))}/>
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <div className="detail-row-content">
                    <input
                      className="detail-title-input"
                      aria-label={`第${index + 1}张标题`}
                      value={row.title}
                      onChange={(event) =>
                        update(row.id, { title: event.target.value })
                      }
                    />
                    <label className="field">
                      图内文案
                      <input
                        value={row.copy}
                        placeholder="无图内文案可留空"
                        onChange={(event) =>
                          update(row.id, { copy: event.target.value, languageCopy: Object.fromEntries(Object.entries(row.languageCopy || {}).filter(([locale]) => locale !== (row.languages?.map(value => value.trim()).find(Boolean) || row.language || language))) })
                        }
                      />
                    </label>
                    <div className="two-fields"><label className="field">颜色变体（逗号分隔）<input value={(row.colors || []).join('、')} placeholder="奶白、灰色、棕色、黑色" onChange={event => update(row.id, { colors: event.target.value.split(/[,，、]/) })}/></label><label className="field">交付语言（逗号分隔）<input value={(row.languages || [row.language || language]).join('、')} onChange={event => update(row.id, { languages: event.target.value.split(/[,，、]/) })}/></label></div>
                    {!row.textless && [...new Set((row.languages || []).map(value => value.trim()).filter(Boolean))].slice(1).map(locale => <label className="field" key={locale}>{locale} 准确文案<input value={row.languageCopy?.[locale] || ''} placeholder="填写此语种文案；缺失时只阻塞相关图位" onChange={event => update(row.id, { languageCopy: { ...row.languageCopy, [locale]: event.target.value }, confirmed: row.confirmed })}/></label>)}
                    <label><input type="checkbox" checked={!!row.textless} onChange={event => update(row.id, { textless: event.target.checked, shareAcrossLanguages: false })}/>无字作品</label>
                    {row.textless && <label><input type="checkbox" checked={!!row.shareAcrossLanguages} disabled={!!row.copy.trim()} onChange={event => update(row.id, { shareAcrossLanguages: event.target.checked })}/>确认可跨语言共用同一成图{row.copy.trim() ? '（请先清空图内文案）' : ''}</label>}
                    <label className="field">全部变体共同缺口（可留空）<input value={row.blockedReason || ''} placeholder="例如：全部颜色的产品尺寸待确认" onChange={event => update(row.id, { blockedReason: event.target.value })}/></label>
                    <label className="field">
                      视觉策划 / 提示词
                      <textarea
                        rows={4}
                        value={row.description}
                        placeholder="描述构图、产品位置、光线、文字层级与保护项。"
                        onChange={(event) =>
                          update(row.id, { description: event.target.value })
                        }
                      />
                    </label>
                    <div
                      className={`qd-target-preview ${target.conflict ? "is-conflict" : ""}`}
                    >
                      <span>
                        {target.conflict
                          ? "目标尺寸需要修正"
                          : `目标 ${target.width} × ${target.height} px`}
                      </span>
                      <small>
                        {target.conflict
                          ? "发现尺寸冲突或超出 64–16384 px"
                          : target.source}
                      </small>
                    </div>
                    {error && (
                      <p className="qd-row-error">
                        <AlertCircle size={12} />
                        {error}
                      </p>
                    )}
                  </div>
                  <div className="detail-row-options">
                    <label className="field">
                      尺寸方式
                      <select
                        value={isAuto ? "auto" : "manual"}
                        onChange={(event) =>
                          update(row.id, {
                            size:
                              event.target.value === "auto"
                                ? "auto"
                                : `${target.conflict ? defaults.width : target.width} × ${target.conflict ? defaults.height : target.height}`,
                          })
                        }
                      >
                        <option value="auto">Auto 自动</option>
                        <option value="manual">手动尺寸</option>
                      </select>
                    </label>
                    {isAuto ? (
                      <p className="qd-auto-rule">
                        {AUTO_SIZE_RULE}
                      </p>
                    ) : (
                      <>
                        <label className="field">
                          尺寸预设
                          <select
                            value={
                              PRESETS.includes(row.size) ? row.size : "custom"
                            }
                            onChange={(event) => {
                              if (event.target.value !== "custom")
                                update(row.id, { size: event.target.value });
                            }}
                          >
                            <option value="custom" disabled>
                              自定义宽 × 高
                            </option>
                            {PRESETS.map((size) => (
                              <option key={size}>{size}</option>
                            ))}
                          </select>
                        </label>
                        <div className="qd-manual-size">
                          <label>
                            宽
                            <input
                              type="number"
                              min={64}
                              max={16384}
                              step={1}
                              aria-label={`第${index + 1}张目标宽度`}
                              value={manual.width || ""}
                              onChange={(event) =>
                                update(row.id, {
                                  size: `${event.target.value || 0} × ${manual.height}`,
                                })
                              }
                            />
                          </label>
                          <span>×</span>
                          <label>
                            高
                            <input
                              type="number"
                              min={64}
                              max={16384}
                              step={1}
                              aria-label={`第${index + 1}张目标高度`}
                              value={manual.height || ""}
                              onChange={(event) =>
                                update(row.id, {
                                  size: `${manual.width} × ${event.target.value || 0}`,
                                })
                              }
                            />
                          </label>
                        </div>
                      </>
                    )}
                    <label className="field">
                      目标分辨率
                      <select
                        value={row.resolution || resolution}
                        onChange={(event) =>
                          update(row.id, { resolution: event.target.value })
                        }
                      >
                        {Array.from(
                          new Set([
                            ...RESOLUTIONS,
                            row.resolution || resolution,
                          ]),
                        ).map((item) => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      图内语种
                      <select
                        value={row.language || language}
                        onChange={(event) =>
                          update(row.id, { language: event.target.value })
                        }
                      >
                        {Array.from(
                          new Set([...LANGUAGES, row.language || language]),
                        ).map((item) => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className={`button ${row.confirmed ? "secondary" : "primary"}`}
                      disabled={!row.confirmed && !!error}
                      onClick={() =>
                        update(row.id, { confirmed: !row.confirmed })
                      }
                    >
                      <Check size={15} />
                      {row.confirmed ? "已确认" : "确认本张"}
                    </button>
                    <button
                      className="icon-button"
                      title="移除此策划"
                      aria-label={`移除第${index + 1}张策划`}
                      onClick={() =>
                        setRows((current) =>
                          current.filter((item) => item.id !== row.id),
                        )
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
            <button
              className="button secondary"
              onClick={() =>
                setRows((current) => [
                  ...current,
                  {
                    id: uid("req"),
                    title: `${current.length + 1} / 新图片`,
                    copy: "",
                    description: "",
                    size: "auto",
                    resolution,
                    language,
                    confirmed: false,
                  },
                ])
              }
            >
              <Plus size={15} />
              添加一张
            </button>
          </div>
        )}
        <div className="modal-footer">
          <p className="muted small">
            {step === 1
              ? "草稿随项目保存，确认逐图策划后再生成。"
              : "图位清单保存后再制作；此步不调用生图或翻译。"}
          </p>
          {step === 2 && (
            <button
              className="button secondary"
              onClick={() => {
                persistRef.current();
                setStep(1);
              }}
            >
              上一步
            </button>
          )}
          <button
            className="button secondary qd-save-draft"
            onClick={() => {
              persistRef.current();
              tell(
                "原文、整套设置与逐图策划已写入项目草稿。可关闭后继续编辑。",
              );
            }}
          >
            <Save size={14} />
            保存草稿
          </button>
          <button
            className="button primary"
            disabled={
              reading ||
              (step === 2 &&
                (!rows.length ||
                  invalidCount > 0 ||
                  rows.some((row) => !row.confirmed)))
            }
            onClick={step === 1 ? () => parseText() : onPlanReady ? () => { persistRef.current(); onPlanReady(); onClose(); } : generate}
          >
            {step === 1
              ? rows.length
                ? "保留策划并继续"
                : "整理逐图策划"
              : onPlanReady ? "保存并进入作品清单" : "创建生图节点"}
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
