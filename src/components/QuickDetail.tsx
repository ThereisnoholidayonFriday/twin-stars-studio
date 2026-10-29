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
import { sampleRequirements } from "../data";
import { now, resolveSize, uid } from "../utils";
import "./QuickDetail.css";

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
}: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onClose: () => void;
  onNotify: (text: string) => void;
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
  const draftId = useRef(
    project.documents.find((doc) => doc.type === DRAFT_TYPE)?.id ||
      uid("detail-draft"),
  );
  const mounted = useRef(true);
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
  }, [rows, platform, brand, source, text, parsedText, resolution, language]);
  useEffect(() => {
    mounted.current = true;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        persistRef.current();
        closeRef.current();
      }
    };
    window.addEventListener("keydown", escape);
    return () => {
      mounted.current = false;
      window.removeEventListener("keydown", escape);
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
    projectRef.current.assets.find((asset) => asset.status === "source") ||
    projectRef.current.assets[0];
  const actualSize = {
    width: product?.width || 1400,
    height: product?.height || 2103,
  };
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

  const readDocument = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      tell("图需文档请小于 10 MB；当前草稿已保留。");
      return;
    }
    setReading(true);
    try {
      const isText = /\.(txt|md)$/i.test(file.name);
      const content = isText ? await file.text() : undefined;
      if (!mounted.current) return;
      documentsRef.current = [
        ...documentsRef.current,
        {
          id: uid("doc"),
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          ...(content !== undefined ? { content } : {}),
          status: isText ? "parsed" : "attached",
        },
      ];
      setSource(file.name);
      if (content !== undefined) setText(content);
      changeRef.current({ documents: documentsRef.current });
      tell(
        isText
          ? "已读取原文，现有策划保留；需要更新策划时，请明确选择重新解析。"
          : "已登记附件。P0 不解析此格式，请粘贴文字；现有策划保持不变。",
      );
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
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) {
      tell("先粘贴图需，或载入示例；未覆盖现有策划。");
      return;
    }
    if (lines.length > 200) {
      tell(
        `原文包含 ${lines.length} 行，原型一次支持 200 张；请分批整理。原文完整保留，没有截断。`,
      );
      return;
    }
    if (replace) setPreviousPlan({ rows, parsedText });
    setRows(
      lines.map((line, index) => ({
        id: uid("req"),
        title: `${String(index + 1).padStart(2, "0")} / ${line.slice(0, 18)}`,
        copy: "",
        description: line,
        size: "auto",
        resolution,
        language,
        confirmed: false,
      })),
    );
    setParsedText(text);
    setStep(2);
    tell(
      replace
        ? `已按原文重新整理 ${lines.length} 张策划。原策划可撤销恢复，请重新逐张确认。`
        : `已按原文逐行整理 ${lines.length} 张策划；未执行 AI 理解，请检查文案与构图。`,
    );
  };
  const loadSample = () => {
    const samples = sampleRequirements().map((row) => ({
      ...row,
      resolution,
      language,
    }));
    setRows((current) => [...current, ...samples]);
    if (!rows.length) {
      setSource("LOOM 春季上新 · 示例图需");
      setText("");
      setParsedText("");
    }
    tell(
      rows.length
        ? "已追加 3 张示例策划，现有内容保留。"
        : "已载入 3 张示例策划，可逐张调整。",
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
    const assets: Asset[] = rows.map((row) => {
      const target = targetSize(row);
      return {
        id: uid("asset"),
        name: `${row.title} · 演示`,
        url: product?.url || "/images/chair.jpg",
        ...actualSize,
        version: 1,
        status: "pending",
        origin: "canvas",
        prompt: `【演示占位，未调用模型】\n平台：${platform}\n品牌：${brand}\n品牌规范：${current.brandRules}\n视觉策划：${row.description}\n图内文案：${row.copy || "无"}\n目标尺寸：${target.width} × ${target.height}（${target.source}）\n目标分辨率：${row.resolution || resolution}\n图内语种：${row.language || language}\n实际占位图片：${actualSize.width} × ${actualSize.height}；不代表达到上述目标。`,
        createdAt: now(),
      };
    });
    const nodes = assets.map((asset, index) => {
      const target = targetSize(rows[index]);
      return {
        id: uid("node"),
        type: "studio",
        parentId: groupId,
        extent: "parent" as const,
        position: {
          x: 36 + (index % 4) * 310,
          y: 75 + Math.floor(index / 4) * 390,
        },
        data: {
          kind: "result" as const,
          label: asset.name,
          assetId: asset.id,
          url: asset.url,
          width: asset.width,
          height: asset.height,
          targetWidth: target.width,
          targetHeight: target.height,
          targetSizeSource: target.source,
          sizeMode:
            rows[index].size === "auto"
              ? ("auto" as const)
              : ("manual" as const),
          resolution: rows[index].resolution || resolution,
          language: rows[index].language || language,
          prompt: asset.prompt,
          status: "演示占位 · 待审核",
          demo: true,
        },
      };
    });
    changeRef.current({
      ...savedDraft,
      assets: [...current.assets, ...assets],
      stage: current.stage === "complete" ? "review" : current.stage,
      nodes: [
        ...current.nodes,
        {
          id: groupId,
          type: "group",
          position: { x: 80, y: 800 },
          style: {
            width: Math.max(650, Math.min(4, assets.length) * 310 + 50),
            height: 100 + Math.ceil(assets.length / 4) * 390,
            background: "rgba(92,112,150,.06)",
            border: "1px solid #9aa8bf",
            borderRadius: 16,
          },
          data: {
            kind: "group",
            label: `快速详情 · ${brand || "未命名品牌"} · 演示占位`,
          },
        },
        ...nodes,
      ],
      tasks: [
        ...current.tasks,
        ...assets.map((asset) => ({
          id: uid("task"),
          name: asset.name,
          status: "completed" as const,
          progress: 100,
          attempts: 1,
          assetId: asset.id,
        })),
      ],
    });
    onNotify(
      `已保存策划并创建 ${assets.length} 张演示占位；实际 ${actualSize.width} × ${actualSize.height}，未执行目标生图或升分辨率。`,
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
        className="modal detail-modal quick-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-label="一键详情"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-heading">
          <div>
            <div className="eyebrow">QUICK DETAIL</div>
            <h2>一份图需，一套完整表达。</h2>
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
            <b>3</b>批量出图
          </span>
          <small className="badge">精简流程 · 演示</small>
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
                <small>P0 读取 TXT / MD 原文；其他格式登记为附件</small>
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
              {source && (
                <div className="detail-source">
                  <FileText size={17} />
                  {source}
                </div>
              )}
              <button className="button secondary" onClick={loadSample}>
                <Sparkles size={15} />
                {rows.length ? "追加 3 张示例策划" : "载入示例图需"}
              </button>
              <div className="qd-autosave">
                <Save size={14} />
                <span>原文与策划随项目自动保存，关闭后可继续编辑。</span>
              </div>
            </div>
            <div>
              <label className="field">
                或直接粘贴需求
                <textarea
                  placeholder="每行描述一张图片的需求。可写明 1200 × 1600 等目标尺寸。"
                  rows={6}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </label>
              <p className="qd-parse-note">
                逐行整理不会猜测文案或构图；请在下一步检查。每批最多 200
                张，超限会提示，不会截断。
              </p>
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
              <strong>目标设置与占位图片分开记录</strong>
              <span>
                演示结果会复用{product ? "当前参考图" : "内置示例图"}，实际为{" "}
                {actualSize.width} × {actualSize.height}{" "}
                px。下方尺寸、分辨率和语种不会被当作已完成的生成结果。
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
                          update(row.id, { copy: event.target.value })
                        }
                      />
                    </label>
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
                        提示词尺寸 → 主参考图尺寸 → 项目默认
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
              : "只生成参考图占位，不执行真实 AI 生成、翻译或升分辨率。"}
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
            onClick={step === 1 ? () => parseText() : generate}
          >
            {step === 1
              ? rows.length
                ? "保留策划并继续"
                : "整理逐图策划"
              : "批量生成演示结果"}
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
