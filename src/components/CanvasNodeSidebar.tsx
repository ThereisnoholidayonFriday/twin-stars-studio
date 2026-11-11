import { useState, type ReactNode } from "react";
import CanvasThumbnail from './CanvasThumbnail';
import type { Node } from "@xyflow/react";
import { productTransferBrief } from '../productTransfer';
import {
  X,
  Download,
  Copy,
  Trash2,
  BookmarkPlus,
  Image,
  ArrowUpRight,
  Sparkles,
  ArrowLeft,
} from "lucide-react";
import type { CanvasNodeData, ModelConfig, Project } from "../types";
import {
  createOperationParams,
  getOperation,
  inferOperation,
  type OperationId,
} from "../canvasOperations";
import { builtinTemplates, type PromptEntry } from "../promptLibrary";
import { SIDEBAR_IMAGE_OPERATIONS } from "../canvasOperations";
import { selectCanvasModel } from "../canvasModel";
import { nodePrompt, resultProducers } from "../canvasSidebar";
import { joinCanvasText } from "../canvasWorkflow";
import {
  CanvasModelPicker,
  CanvasOutputSettings,
  OperationFields,
  type OutputValue,
} from "./CanvasFields";
import "./CanvasNodeSidebar.css";

type Card = Node<CanvasNodeData>;
export type SidebarTask = {
  operation: OperationId;
  data?: Partial<CanvasNodeData>;
  sourceIds?: string[];
  run?: boolean;
};
type Props = {
  node?: Card;
  promptTemplates?: PromptEntry[];
  count: number;
  project: Project;
  models: ModelConfig[];
  images: Card[];
  sources: Card[];
  groupImages: Card[];
  busy: boolean;
  saving: boolean;
  onClose: () => void;
  onPatch: (data: Partial<CanvasNodeData>, record?: boolean) => void;
  onHistory: () => void;
  onSavePrompt: () => void;
  onCreate: (task: SidebarTask) => void;
  onRun: () => void;
  onFocus: (id: string) => void;
  onEdit: () => void;
  onSave: () => void;
  onCollectPrompt?: (id: string) => void;
  onCollect?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleGroup: () => void;
  onUngroup: () => void;
  onGroup: () => void;
  onReferences: () => void;
  onRemoveReference: (id: string) => void;
  onSettings: () => void;
  onNotify: (message: string) => void;
};
const tabs = ["常用", "快速编辑", "图片反推", "提示词记录"] as const;
export default function CanvasNodeSidebar(props: Props) {
  const { node, count, project, models, busy } = props;
  const [tab, setTab] = useState<(typeof tabs)[number]>("常用");
  const [productId, setProductId] = useState("");
  const [replace, setReplace] = useState(false);
  const templates = props.promptTemplates ?? builtinTemplates;
  const [reverseTemplateId, setReverseTemplateId] = useState(templates[0]?.id || "");
  const [reverseInstructions, setReverseInstructions] = useState(templates[0]?.prompt || "");
  const [quickPrompt, setQuickPrompt] = useState("");
  const [language, setLanguage] = useState("English");
  const [imageModel, setImageModel] = useState(
    () => selectCanvasModel(models, "generate")?.id || "",
  );
  const [textModel, setTextModel] = useState(
    () =>
      selectCanvasModel(
        models,
        node?.data.kind === "prompt" ? "prompt-edit" : "prompt-reverse",
      )?.id || "",
  );
  const [output, setOutput] = useState<OutputValue>({
    sizeMode: "auto",
    ratio: "1:1",
    width: node?.data.width || 1024,
    height: node?.data.height || 1024,
    resolution: "2K",
    count: 1,
  });
  const copy = async (text: string) => {
    try {
      if (window.studioDesktop?.clipboard)
        await window.studioDesktop.clipboard.writeText(text);
      else await navigator.clipboard.writeText(text);
      props.onNotify("已复制到剪贴板。");
    } catch {
      props.onNotify("复制失败，请选中文字后复制。");
    }
  };
  const action = (
    label: string,
    run: () => void,
    disabled = false,
    primary = false,
    icon?: ReactNode,
  ) => (
    <button
      type="button"
      className={primary ? "cns-primary" : ""}
      disabled={disabled}
      onClick={run}
    >
      {icon}
      {label}
    </button>
  );
  const modelPicker = (operation: OperationId, text = false) => (
    <label className="cns-field">
      <span>{text ? "文本模型" : "图像模型"}</span>
      <CanvasModelPicker
        operation={operation}
        params={{}}
        models={models}
        modelId={text ? textModel : imageModel}
        onChange={text ? setTextModel : setImageModel}
      />
    </label>
  );
  const reverseControls = <>
    {modelPicker("prompt-reverse", true)}
    <label className="cns-field">
      <span>反推提示词模板</span>
      <select aria-label="反推提示词模板" value={reverseTemplateId} disabled={busy} onChange={event => {
        const template = templates.find(item => item.id === event.target.value);
        setReverseTemplateId(event.target.value);
        setReverseInstructions(template?.prompt || "");
      }}>
        <option value="">默认图片分析</option>
        {templates.map(template => <option key={template.id} value={template.id}>{template.title}</option>)}
      </select>
    </label>
    <details className="cns-template-editor">
      <summary>修改本次反推要求</summary>
      <label className="cns-field">
        <textarea aria-label="本次反推要求" value={reverseInstructions} disabled={busy} onChange={event => setReverseInstructions(event.target.value)} placeholder="可补充本次需要分析的重点…" />
      </label>
    </details>
  </>;
  const outputData = (): Partial<CanvasNodeData> => ({
    ...output,
    sizeMode: output.sizeMode === "custom" ? "manual" : "auto",
    outputSizeMode: output.sizeMode,
    modelId: imageModel,
  });
  const picture = node && ["image", "result"].includes(node.data.kind);
  const operation = node ? inferOperation(node.data) : "generate";
  const prompt = node ? nodePrompt(node, project) : "";
  const generationPrompt =
    node?.data.generationPrompt ??
    project.assets.find((a) => a.id === node?.data.assetId)?.prompt ??
    prompt;
  const producers = node
    ? resultProducers(project.nodes, project.edges, node.id)
    : [];
  const tasks = project.nodes.filter(
    (n) => n.data.sidebarSourceId === node?.id,
  );
  const taskIds = new Set(tasks.map((n) => n.id));
  const resultIds = new Set(
    project.edges.filter((e) => taskIds.has(e.source)).map((e) => e.target),
  );
  const textResult = project.nodes
    .filter(
      (n) => resultIds.has(n.id) && n.data.kind === "prompt" && !n.data.stale,
    )
    .at(-1);
  const latestTask = tasks.at(-1);
  const textEditor = (label: string) => (
    <label className="cns-field">
      <span>{label}</span>
      <textarea
        aria-label={label}
        value={prompt}
        placeholder="描述画面或填写提示词…"
        disabled={busy}
        onFocus={props.onHistory}
        onChange={(e) => props.onPatch({ prompt: e.target.value }, false)}
        onBlur={props.onSavePrompt}
      />
    </label>
  );
  const thumbnails = (images: Card[], select = false, remove = false) => (
    <div className="cns-images">
      {images.length ? (
        images.map((image) => (
          <div key={image.id} className="cns-image-row">
            <button
              className={
                select &&
                (node?.data.primaryReferenceId || images[0]?.id) === image.id
                  ? "is-current"
                  : ""
              }
              aria-pressed={
                select
                  ? (node?.data.primaryReferenceId || images[0]?.id) ===
                    image.id
                  : undefined
              }
              disabled={select && busy}
              onClick={() =>
                select
                  ? props.onPatch({ primaryReferenceId: image.id })
                  : props.onFocus(image.id)
              }
            >
              <CanvasThumbnail
                src={image.data.url}
                sourceWidth={image.data.width}
                sourceHeight={image.data.height}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <span>{image.data.label}</span>
              {select &&
                (node?.data.primaryReferenceId || images[0]?.id) ===
                  image.id && <small>输出</small>}
            </button>
            {select && action("定位", () => props.onFocus(image.id))}
            {remove && (
              <button
                aria-label={`移除输入 ${image.data.label}`}
                disabled={busy}
                onClick={() => props.onRemoveReference(image.id)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))
      ) : (
        <p className="cns-hint">还没有图片，请先添加输入。</p>
      )}
    </div>
  );
  const create = (
    operation: OperationId,
    data: Partial<CanvasNodeData> = {},
    sourceIds = node ? [node.id] : [],
    run = true,
  ) => props.onCreate({ operation, data, sourceIds, run });
  const typeName = picture
    ? node?.data.kind === "result"
      ? "生成结果"
      : "参考图片"
    : node?.data.kind === "prompt"
      ? "文本与提示词"
      : node?.data.kind === "group"
        ? "图片组"
        : getOperation(operation).label;
  return (
    <aside
      className="canvas-node-sidebar"
      aria-label="节点操作侧栏"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.onClose();
        }
      }}
    >
      <header className="cns-heading">
        <div>
          <small>{count > 1 ? "批量操作" : typeName}</small>
          <h2>
            {count > 1
              ? `已选择 ${count} 个节点`
              : picture
                ? "围绕这张图创作"
                : node?.data.label}
          </h2>
        </div>
        <button aria-label="返回画布" title="返回画布" onClick={props.onClose}>
          <ArrowLeft size={18} />
        </button>
      </header>
      {count > 1 ? (
        <div className="cns-body">
          <p className="cns-hint">操作应用于当前选择的全部节点。</p>
          {action("复制所选节点", props.onDuplicate, busy)}
          {action("将所选节点分组", props.onGroup, busy)}
          {action("删除所选节点", props.onDelete, busy)}
        </div>
      ) : (
        node && (
          <>
            {picture && (
              <div className="cns-summary">
                {node.data.url ? (
                  <CanvasThumbnail src={node.data.url} sourceWidth={node.data.width} sourceHeight={node.data.height} alt={node.data.label} />
                ) : (
                  <Image size={28} />
                )}
                <div>
                  <strong>{node.data.label}</strong>
                  <small>
                    {node.data.width && node.data.height
                      ? `${node.data.width} × ${node.data.height} px`
                      : "尚未导入图片"}
                  </small>
                </div>
              </div>
            )}
            {picture && (
              <div
                className="cns-tabs"
                role="tablist"
                aria-label="图片操作分类"
              >
                {tabs.map((name) => (
                  <button
                    key={name}
                    role="tab"
                    aria-selected={tab === name}
                    onClick={() => setTab(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            <div className="cns-body">
              {busy && (
                <p role="status" className="cns-hint">
                  正在处理，请稍候。可查看图片和提示词记录。
                </p>
              )}
              {!!latestTask?.data.executionMessage && (
                <p role="status" className="cns-status">
                  {String(latestTask.data.executionMessage)}
                </p>
              )}
              {picture && tab === "常用" && (
                <>
                  <p className="cns-hint">
                    从当前图片出发，提取提示词或创建新的图片版本。
                  </p>
                  {reverseControls}
                  {action(
                    "自动反推提示词",
                    () => create("prompt-reverse", { modelId: textModel, prompt: reverseInstructions }),
                    busy || !node.data.url,
                    true,
                    <Sparkles size={15} />,
                  )}
                  {textResult && (
                    <div className="cns-result">
                      <small>最近的提示词结果</small>
                      <p>{textResult.data.prompt}</p>
                      {props.onCollectPrompt && action("收藏到提示词库",()=>props.onCollectPrompt!(textResult.id))}
                      {action("载入提示词修改", () => {
                        props.onPatch({ prompt: textResult.data.prompt });
                        setTab("图片反推");
                      })}
                    </div>
                  )}
                  {action(
                    "替换画面中的产品",
                    () => setReplace((v) => !v),
                    busy || !node.data.url,
                  )}
                  {replace && (
                    <section className="cns-section">
                      <label className="cns-field">
                        <span>选择产品参考图</span>
                        <select
                          aria-label="产品参考图"
                          value={productId}
                          onChange={(e) => setProductId(e.target.value)}
                        >
                          <option value="">选择画布上的产品图片</option>
                          {project.nodes
                            .filter(
                              (n) =>
                                n.id !== node.id && n.data.url && !n.data.stale,
                            )
                            .map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.data.label}
                              </option>
                            ))}
                        </select>
                      </label>
                      <p className="cns-hint">
                        产品图锁定结构与材质，场景图决定受光和投影。使用选区时，请包含需要更新的地面阴影。
                      </p>
                      {modelPicker("migrate")}
                      {action(
                        "执行产品替换",
                        () =>
                          create(
                            "migrate",
                            {
                              ...outputData(),
                              primaryReferenceId: node.id,
                              params: createOperationParams("migrate"),
                              prompt: productTransferBrief,
                            },
                            [productId, node.id],
                          ),
                        busy ||
                          !project.nodes.some(
                            (n) => n.id === productId && n.data.url,
                          ),
                        true,
                      )}
                    </section>
                  )}
                  {action(
                    "修改提示词并生图",
                    () => setTab("图片反推"),
                    !node.data.url,
                  )}
                  {node.data.kind === "result" && (
                    <section className="cns-section">
                      <small>生成信息</small>
                      {generationPrompt ? (
                        <>
                          <p className="cns-prompt-preview">
                            {generationPrompt}
                          </p>
                          {action(
                            "复制生成提示词",
                            () => void copy(generationPrompt),
                          )}
                        </>
                      ) : (
                        <p className="cns-hint">这张图片没有保存生成提示词。</p>
                      )}
                      {producers.map((p) => (
                        <button key={p.id} onClick={() => props.onFocus(p.id)}>
                          定位来源：{p.data.label}
                          <ArrowUpRight size={14} />
                        </button>
                      ))}
                      {action(
                        "创建新的修改分支",
                        () =>
                          create(
                            "generate",
                            { ...outputData(), prompt },
                            [node.id],
                            false,
                          ),
                        busy || !node.data.url,
                      )}
                    </section>
                  )}
                </>
              )}
              {picture && tab === "快速编辑" && (
                <>
                  <p className="cns-hint">只描述需要改变的部分，其余内容尽量保持原样。</p>
                  <label className="cns-field">
                    <textarea aria-label="快速编辑要求" placeholder="例如：把背景改成海边日落，保留人物和产品" value={quickPrompt} disabled={busy} onChange={event => setQuickPrompt(event.target.value)} />
                  </label>
                  {modelPicker("generate")}
                  {action("生成修改图", () => create("generate", {
                    ...outputData(), outputSizeMode: "original", resolution: "original", prompt: quickPrompt,
                  }), busy || !node.data.url || !quickPrompt.trim(), true)}
                  <p className="cns-hint">编辑后新增结果图片，原图保留。</p>
                  {action(
                    "打开图层编辑器",
                    props.onEdit,
                    busy || !node.data.url,
                  )}
                </>
              )}
              {picture && tab === "图片反推" && (
                <>
                  {reverseControls}
                  {action("反推图片提示词", () => create("prompt-reverse", { modelId: textModel, prompt: reverseInstructions }), busy || !node.data.url, true)}
                  <hr className="cns-divider" />
                  {textEditor("图片提示词")}
                  {action(
                    "保存提示词版本",
                    props.onSavePrompt,
                    busy || !prompt.trim(),
                  )}
                  {modelPicker("generate")}
                  <CanvasOutputSettings
                    value={output}
                    onChange={(patch) => setOutput((v) => ({ ...v, ...patch }))}
                    showCount
                  />
                  {action(
                    "生成新版本",
                    () => create("generate", { ...outputData(), prompt }),
                    busy || !node.data.url || !prompt.trim(),
                    true,
                  )}
                </>
              )}
              {picture && tab === "提示词记录" && (
                <>
                  {!node.data.promptHistory?.length && (
                    <p className="cns-hint">
                      暂无版本记录。保存提示词或执行后，记录会保存在此项目中。
                    </p>
                  )}
                  {prompt && !node.data.promptHistory?.length && (
                    <section className="cns-result">
                      <small>已有提示词</small>
                      <p>{prompt}</p>
                      {action("复制提示词", () => void copy(prompt))}
                    </section>
                  )}
                  {[...(node.data.promptHistory || [])]
                    .reverse()
                    .map((record) => (
                      <section className="cns-result" key={record.id}>
                        <small>
                          {record.source === "saved" ? "已保存" : "执行记录"} ·{" "}
                          {new Date(record.createdAt).toLocaleString()}
                        </small>
                        <p>{record.text}</p>
                        <div className="cns-row">
                          {action("复制", () => void copy(record.text))}
                          {action(
                            "载入编辑区",
                            () => {
                              props.onPatch({ prompt: record.text });
                              setTab("图片反推");
                            },
                            busy,
                          )}
                        </div>
                      </section>
                    ))}
                </>
              )}
              {node.data.kind === "prompt" && (
                <>
                  {textEditor("文本与提示词内容")}
                  <div className="cns-row">
                    {props.onCollectPrompt && action("收藏到提示词库",()=>props.onCollectPrompt!(node.id),!prompt.trim())}
                    {action("复制文本", () => void copy(prompt), !prompt)}
                    {action(
                      "保存版本",
                      props.onSavePrompt,
                      busy || !prompt.trim(),
                    )}
                  </div>
                  {modelPicker("prompt-edit", true)}
                  <div className="cns-row">
                    {action(
                      "精简表达",
                      () =>
                        create("prompt-edit", {
                          modelId: textModel,
                          params: {
                            ...createOperationParams("prompt-edit"),
                            editMode: "simplify",
                          },
                        }),
                      busy || !prompt.trim(),
                    )}
                    {action(
                      "补充细节",
                      () =>
                        create("prompt-edit", {
                          modelId: textModel,
                          params: {
                            ...createOperationParams("prompt-edit"),
                            editMode: "refine",
                          },
                        }),
                      busy || !prompt.trim(),
                    )}
                  </div>
                  <label className="cns-field">
                    <span>翻译为</span>
                    <select
                      aria-label="侧栏翻译语言"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                    >
                      {[
                        "简体中文",
                        "English",
                        "日本語",
                        "Deutsch",
                        "Français",
                        "Español",
                      ].map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                  {action(
                    "执行翻译",
                    () =>
                      create("prompt-edit", {
                        modelId: textModel,
                        language,
                        params: {
                          ...createOperationParams("prompt-edit"),
                          editMode: "translate",
                        },
                      }),
                    busy || !prompt.trim(),
                  )}
                  {action(
                    "以此提示词创建生图节点",
                    () =>
                      create(
                        "generate",
                        { modelId: imageModel },
                        [node.id],
                        false,
                      ),
                    busy || !prompt.trim(),
                    true,
                  )}
                </>
              )}
              {node.data.kind === "group" && (
                <>
                  <p className="cns-hint">
                    组内共 {props.groupImages.length}{" "}
                    张图片。点击缩略图定位图片。
                  </p>
                  {thumbnails(props.groupImages)}
                  {action(
                    node.data.collapsed ? "展开图片组" : "折叠图片组",
                    props.onToggleGroup,
                    busy,
                  )}
                  {action("解除分组，保留图片", props.onUngroup, busy)}
                </>
              )}
              {["image-collect", "image-select"].includes(operation) &&
                !picture &&
                node.data.kind !== "prompt" && (
                  <>
                    <p className="cns-hint">
                      {operation === "image-select"
                        ? "选择一张图片传递给下游。"
                        : "按当前输入顺序收集图片，执行后输出新的结果节点。"}
                    </p>
                    {thumbnails(
                      props.images,
                      operation === "image-select",
                      true,
                    )}
                    {operation === "image-select" &&
                      node.data.primaryReferenceId &&
                      !props.images.some(
                        (n) => n.id === node.data.primaryReferenceId,
                      ) && <p role="alert">原选择已不在输入中，请重新选择。</p>}
                    {action("添加图片输入", props.onReferences, busy)}
                    {action(
                      operation === "image-select" ? "执行筛选" : "执行收集",
                      props.onRun,
                      busy || !props.images.length,
                      true,
                    )}
                  </>
                )}
              {operation === "text-join" && node.data.kind !== "prompt" && (
                <>
                  <section className="cns-section">
                    <small>输入文本 · 按连接顺序</small>
                    {props.sources
                      .filter((n) => n.data.kind === "prompt")
                      .map((n) => (
                        <div className="cns-result" key={n.id}>
                          <button onClick={() => props.onFocus(n.id)}>
                            {n.data.label}
                            <ArrowUpRight size={14} />
                          </button>
                          <p>{n.data.prompt}</p>
                        </div>
                      ))}
                  </section>
                  {textEditor("追加文本")}
                  <fieldset disabled={busy}>
                    <OperationFields
                      operation="text-join"
                      params={{
                        ...createOperationParams("text-join"),
                        ...node.data.params,
                      }}
                      onChange={(params) => props.onPatch({ params })}
                    />
                  </fieldset>
                  <label className="cns-field">
                    <span>拼接预览</span>
                    <textarea
                      aria-label="拼接预览"
                      readOnly
                      value={joinCanvasText(
                        props.sources
                          .filter((n) => n.data.kind === "prompt")
                          .map((n) => n.data.prompt),
                        prompt,
                        {
                          ...createOperationParams("text-join"),
                          ...node.data.params,
                        },
                      )}
                    />
                  </label>
                  {action(
                    "复制拼接结果",
                    () =>
                      void copy(
                        joinCanvasText(
                          props.sources
                            .filter((n) => n.data.kind === "prompt")
                            .map((n) => n.data.prompt),
                          prompt,
                          {
                            ...createOperationParams("text-join"),
                            ...node.data.params,
                          },
                        ),
                      ),
                  )}
                  {action("执行拼接", props.onRun, busy, true)}
                </>
              )}
              {!models.length && (picture || node.data.kind === "prompt") && (
                <section className="cns-section">
                  <p className="cns-hint">
                    尚未配置模型。本地编辑可以直接使用；AI 操作需要先添加模型。
                  </p>
                  {action("前往模型设置", props.onSettings)}
                </section>
              )}
              {picture && <details className="cns-more cns-image-tools">
                <summary>其他图片操作</summary>
                <p className="cns-hint">选择工具后创建连接当前图片的操作节点，可继续设置参数与参考图。</p>
                {SIDEBAR_IMAGE_OPERATIONS.map(op => <button key={op.id} disabled={busy || !node.data.url} onClick={() => create(op.id, { ...outputData(), modelId: selectCanvasModel(models, op.id, createOperationParams(op.id))?.id, params: createOperationParams(op.id) }, [node.id], false)}>{op.label}</button>)}
              </details>}
              <details className="cns-more">
                <summary>更多操作</summary>
                <label className="cns-field">
                  <span>节点名称</span>
                  <input
                    aria-label="侧栏节点名称"
                    value={node.data.label}
                    disabled={busy}
                    onFocus={props.onHistory}
                    onChange={(e) => props.onPatch({ label: e.target.value })}
                  />
                </label>
                {picture && (
                  <>
                    {action(
                      props.saving ? "保存中…" : "保存原图",
                      props.onSave,
                      props.saving || !node.data.url,
                      false,
                      <Download size={14} />,
                    )}
                    {props.onCollect &&
                      action(
                        "收藏到公共资产库",
                        props.onCollect,
                        busy || !node.data.url,
                        false,
                        <BookmarkPlus size={14} />,
                      )}
                  </>
                )}
                {action(
                  "复制节点",
                  props.onDuplicate,
                  busy,
                  false,
                  <Copy size={14} />,
                )}
                {action(
                  "删除节点",
                  props.onDelete,
                  busy,
                  false,
                  <Trash2 size={14} />,
                )}
                <p className="cns-hint">
                  删除只移除画布节点，可撤销；素材库原文件保留。
                </p>
              </details>
            </div>
          </>
        )
      )}
    </aside>
  );
}
