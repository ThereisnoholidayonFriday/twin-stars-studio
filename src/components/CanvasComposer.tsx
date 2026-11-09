import InlineInput, { insertInline } from './InlineInput';
import CanvasThumbnail from './CanvasThumbnail';
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Paperclip,
  Plus,
  Settings2,
  Sparkles,
  X,
  MousePointer2,
  ScanLine,
  Orbit,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { useCanvasComposerPosition } from "./useCanvasComposerPosition";
import type { Asset, ModelConfig } from "../types";
import {
  getOperation,
  supportsOperationModel,
  type OperationId,
} from "../canvasOperations";
import { nodeControls, OUTPUT_RATIOS } from "../canvasNodeUI";
import {
  CanvasOutputSettings,
  CanvasTextTools,
  CanvasModelPicker,
  OperationFields,
  type OutputValue,
} from "./CanvasFields";
import "./CanvasComposer.css";
export type CanvasComposerValue = OutputValue & {
  prompt: string;
  modelId: string;
  language: string;
  params: Record<string, unknown>;
  primaryReferenceId?: string;
};
export type CanvasComposerProps = {
  promptTemplates?: import("../promptLibrary").PromptEntry[];
  anchorId?: string;
  visible?: boolean;
  operation: OperationId;
  value: CanvasComposerValue;
  refs: Asset[];
  referenceRoles?: Record<string, string[]>;
  models: ModelConfig[];
  onChange: (patch: Partial<CanvasComposerValue>) => void;
  onOperationChange: (operation: OperationId) => void;
  onSubmit: () => void;
  onImportImages: (files: File[], role?: string) => void;
  onImportAttachment: (files: File[]) => void;
  onEditReference: (asset: Asset) => void;
  onAngleReference: (asset: Asset) => void;
  onDetail: () => void;
  contextLabel?: string;
  connectedPrompt?: string;
  busy?: boolean;
  resolvedSize?: {
    width: number;
    height: number;
    source?: string;
    conflict?: boolean | string;
  };
  attachmentNames?: string[];
  onRemoveReference?: (asset: Asset) => void;
  onChooseReferences?: (role?: string) => void;
  onTranslate?: (language: string) => void;
};

export default function CanvasComposer({
  promptTemplates = [],
  operation,
  value,
  refs,
  referenceRoles,
  models,
  onChange,
  onSubmit,
  onImportImages,
  onImportAttachment,
  onEditReference,
  onAngleReference,
  onDetail,
  busy = false,
  resolvedSize,
  attachmentNames = [],
  onRemoveReference,
  onChooseReferences,
  onTranslate,
  anchorId,
  connectedPrompt,
  visible = true,
}: CanvasComposerProps) {
  const definition = getOperation(operation),
    ui = nodeControls(operation, value.params);
  const root = useRef<HTMLDivElement>(null),
    imageInput = useRef<HTMLInputElement>(null),
    attachmentInput = useRef<HTMLInputElement>(null);
  const importRole = useRef<string | undefined>(undefined);
  const openImages = (role?: string) => {
    importRole.current = role;
    imageInput.current?.click();
  };
  const [collapsed, setCollapsed] = useState(false),
    [paramsOpen, setParamsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const position = useCanvasComposerPosition(root, anchorId, expanded, visible);
  useEffect(() => {
    setExpanded(false);
  }, [anchorId, visible]);
  const toggleExpanded = () => {
    setExpanded((value) => !value);
    setCollapsed(false);
    requestAnimationFrame(() =>
      promptInput.current?.focus({ preventScroll: true }),
    );
  };
  const primary =
    refs.find((asset) => asset.id === value.primaryReferenceId) || refs[0];
  const imageRoles = definition.inputs.filter(
    (input) => input.kind === "image",
  );
  const missingRole = imageRoles.find(
    (role, index) =>
      role.required &&
      !(referenceRoles ? referenceRoles[role.key]?.length : refs.some((asset) => asset.id === value.params[`${role.key}AssetId`]) || refs[index]),
  );
  const modelMissing =
    ui.model &&
    !models.some(
      (model) =>
        model.id === value.modelId &&
        supportsOperationModel(operation, model.capabilities, value.params),
    );
  const conflict = ui.size && !!resolvedSize?.conflict;
  const disabled = busy || !!missingRole || conflict || modelMissing;
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.cc-parameters,[aria-label="功能参数"]')) setParamsOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, []);
  return (
    <div
      ref={root}
      className={`cc-composer cc-v2 cc-node-follow nodrag nopan nowheel ${operation === "detail" ? "cc-detail" : ""} ${collapsed ? "is-collapsed" : ""} ${expanded ? "is-expanded" : ""}`}
      style={position}
      hidden={!visible}
      data-anchor-id={anchorId}
      aria-label="画布创作框"
      role="region"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          setParamsOpen(false);
          setExpanded(false);
        }
      }}
    >
      <input
        hidden
        type="file"
        multiple
        ref={imageInput}
        accept="image/*"
        aria-label="导入参考图片"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          if (files.length) onImportImages(files, importRole.current);
          importRole.current = undefined;
          event.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        multiple
        ref={attachmentInput}
        accept=".txt,.md,.pdf,.doc,.docx,.xlsx,.xmind,.json"
        aria-label="导入图需附件"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          if (files.length) onImportAttachment(files);
          event.target.value = "";
        }}
      />
      <header className="cc-header">
        <span className="cc-operation-title">
          <Sparkles size={14} />
          <span>{definition.label}</span>
        </span>
        <div className="cc-v2-header-spacer" />
        <button
          className="cc-icon-button"
          aria-label={expanded ? "收起大编辑器" : "展开大编辑器"}
          title={expanded ? "收起大编辑器" : "展开大编辑器"}
          aria-expanded={expanded}
          onClick={toggleExpanded}
        >
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button
          className="cc-icon-button"
          aria-label="功能参数"
          aria-expanded={paramsOpen}
          title="功能参数"
          onClick={() => {
            setParamsOpen(!paramsOpen);
          }}
        >
          <Settings2 size={14} />
        </button>
        <button
          className="cc-icon-button"
          aria-label={collapsed ? "展开创作框" : "折叠创作框"}
          onClick={() => {
            setCollapsed(!collapsed);
            setExpanded(false);
          }}
        >
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </header>
      {!collapsed && (
        <>
          {operation === "prompt-reverse" && <label className="prompt-template-select">反推模板<select aria-label="选择反推模板" value="" disabled={busy} onChange={e=>{const entry=promptTemplates.find(t=>t.id===e.target.value);if(entry)onChange({prompt:entry.prompt});}}><option value="">选择模板填入分析要求…</option>{promptTemplates.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label>}
          {paramsOpen && (
            <section
              className="cc-parameters"
              aria-label={`${definition.label}参数`}
            >
              {imageRoles.length > 1 && (
                <div className="cc-v2-roles">
                  {imageRoles.map((role, index) => (
                    <label className="cf-param" key={role.key}>
                      <span>{role.label}</span>
                      <select
                        aria-label={`${role.label}参考图片`}
                        value={String(value.params[`${role.key}AssetId`] || "")}
                        onChange={(event) =>
                          onChange({
                            params: {
                              ...value.params,
                              [`${role.key}AssetId`]: event.target.value,
                            },
                          })
                        }
                      >
                        <option value="">
                          {refs[index]?.name || "选择图片"}
                        </option>
                        {refs.map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              <OperationFields
                operation={operation}
                params={value.params}
                onChange={(params) => onChange({ params })}
                fields={operation === "detail" ? definition.params.filter(param => ["workflow", "protectProduct"].includes(param.key)) : undefined}
              />
            </section>
          )}
          {operation === "detail" && <div className="cc-detail-references">
            {imageRoles.map(role => {
              const images = refs.filter(asset => referenceRoles?.[role.key]?.includes(asset.id));
              return <section key={role.key} className="cc-detail-reference-row">
                <div><strong>{role.key === "product" ? "产品图" : "参考图"}</strong><small>{images.length} / {role.maxItems || 20}</small></div>
                <div className="cc-detail-reference-images">{images.map(asset => <div key={asset.id}><CanvasThumbnail src={asset.url} sourceWidth={asset.width} sourceHeight={asset.height} alt={asset.name} />{onRemoveReference && <button title={`移除 ${asset.name}`} aria-label={`移除 ${asset.name}`} onClick={() => onRemoveReference(asset)}><X size={11}/></button>}</div>)}</div>
                <button className="cc-add-reference" title={`上传${role.label}`} aria-label={`上传${role.label}`} disabled={busy || images.length >= (role.maxItems || 20)} onClick={() => openImages(role.key)}><Plus size={16}/></button>
                <button className="cc-detail-canvas-reference" onClick={() => onChooseReferences?.(role.key)}>画布选择</button>
              </section>;
            })}
            <OperationFields operation="detail" params={value.params} onChange={params => onChange({ params })} fields={definition.params.filter(param => param.key === "productName")} />
          </div>}
          {operation !== "detail" && (refs.length > 0 || attachmentNames.length > 0) && (
            <div className="cc-references">
              <div className="cc-reference-list">
                {refs.map((asset, index) => (
                  <div
                    className={`cc-reference ${primary?.id === asset.id ? "is-primary" : ""}`}
                    key={`${asset.id}-${index}`}
                  >
                    <button
                      className="cc-reference-image"
                      aria-label={`插入图片引用 ${asset.name}`}
                      title={asset.name}
                      aria-pressed={primary?.id === asset.id}
                      onClick={() => insertInline(promptInput.current, { type: 'image', id: asset.id, label: asset.name, url: asset.url, version: String(asset.version) }, prompt => onChange({ prompt }))}
                    >
                      <CanvasThumbnail src={asset.url} sourceWidth={asset.width} sourceHeight={asset.height} alt={asset.name} />
                      {primary?.id === asset.id && <span>主参考</span>}
                    </button>
                    {onRemoveReference && (
                      <button
                        className="cc-reference-remove"
                        aria-label={`移除参考 ${asset.name}`}
                        onClick={() => onRemoveReference(asset)}
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                ))}
                {attachmentNames.map((name, index) => (
                  <span
                    key={`${name}-${index}`}
                    className="cc-attachment"
                    title={name}
                  >
                    <FileText size={13} />
                    {name}
                  </span>
                ))}
                <button
                  className="cc-add-reference"
                  aria-label="添加参考图片"
                  onClick={() => openImages()}
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          )}
          <div className="cc-v2-input-tools">
            <button onClick={() => openImages()}>
              <Plus size={12} />
              上传
            </button>
            {ui.references && (
              <button onClick={() => onChooseReferences?.()}>
                <MousePointer2 size={12} />
                画布参考
              </button>
            )}
            {ui.mask && (
              <button
                disabled={!primary}
                onClick={() => primary && onEditReference(primary)}
              >
                <ScanLine size={12} />
                选区
              </button>
            )}
            {ui.angle && (
              <button
                disabled={!primary}
                onClick={() => primary && onAngleReference(primary)}
              >
                <Orbit size={12} />
                多角度
              </button>
            )}
          </div>
          {connectedPrompt?.trim() && <p className="cc-connected-prompt">已连接文本提示词，可直接生成；下方可补充要求。</p>}
          {ui.prompt && (
            <InlineInput imageSources={refs}
              className="cc-prompt"
              ref={promptInput}
              aria-label="创作描述"
              value={value.prompt}
              rows={2}
              placeholder={
                operation === "prompt-reverse"
                  ? "填写需要分析的重点…"
                  : connectedPrompt?.trim()
                    ? "将使用已连接文本的提示词；这里可选补充要求…"
                    : "描述画面，或上传图片进行编辑…"
              }
              onChange={(event) => onChange({ prompt: event.target.value })}
              onKeyDown={(event) => {
                if (
                  (event.ctrlKey || event.metaKey) &&
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  !disabled
                ) {
                  event.preventDefault();
                  onSubmit();
                }
              }}
            />
          )}
          {!ui.prompt && !paramsOpen && (
            <div className="cc-v2-local-fields">
              <OperationFields
                operation={operation}
                params={value.params}
                onChange={(params) => onChange({ params })}
                fields={ui.primaryParams}
              />
            </div>
          )}
          {operation === "detail" && <section className="cc-detail-settings" aria-label="详情页设置">
            <OperationFields operation="detail" params={value.params} onChange={params => onChange({ params })} fields={definition.params.filter(param => !["workflow", "productName", "protectProduct"].includes(param.key))} />
            <div className="cc-detail-output">
              <label className="cf-param"><span>比例</span><select aria-label="详情页比例" value={value.sizeMode === "ratio" ? value.ratio : "auto"} onChange={event => onChange(event.target.value === "auto" ? { sizeMode: "auto" } : { sizeMode: "ratio", ratio: event.target.value })}><option value="auto">智能</option>{OUTPUT_RATIOS.map(ratio => <option key={ratio}>{ratio}</option>)}</select></label>
              <label className="cf-param"><span>画质</span><select aria-label="详情页画质" value={value.resolution === "original" ? "2K" : value.resolution} onChange={event => onChange({ resolution: event.target.value as "1K" | "2K" | "4K" })}><option value="1K">标准 1K</option><option value="2K">高清 2K</option><option value="4K">超清 4K</option></select></label>
            </div>
          </section>}
          <div className="cc-toolbar">
            <div className="cc-import-actions">
              <button
                className="cc-icon-button"
                aria-label="导入图片"
                title="导入图片"
                onClick={() => openImages()}
              >
                <ImagePlus size={15} />
              </button>
              <button
                className="cc-icon-button"
                aria-label="导入附件"
                title="导入附件"
                onClick={() => attachmentInput.current?.click()}
              >
                <Paperclip size={14} />
              </button>
            </div>
            {ui.model && (
              <CanvasModelPicker
                operation={operation}
                params={value.params}
                models={models}
                modelId={value.modelId}
                onChange={(modelId) => onChange({ modelId })}
              />
            )}
            {operation !== "detail" && <CanvasOutputSettings
              value={value}
              onChange={(patch) =>
                onChange({
                  ...patch,
                  ...(patch.count
                    ? { params: { ...value.params, count: patch.count } }
                    : {}),
                })
              }
              showSize={ui.size}
              showResolution={ui.resolution}
              showCount={ui.count}
            />}
            {ui.text && (
              <CanvasTextTools
                prompt={value.prompt}
                language={value.language}
                onLanguage={(language) => onChange({ language })}
                onTranslate={(language) => onTranslate?.(language)}
              />
            )}
            <button
              className="cc-submit"
              aria-label={definition.buttonLabel}
              title={definition.buttonLabel}
              disabled={disabled}
              onClick={onSubmit}
            >
              {busy ? <Loader2 size={17} /> : <ArrowUp size={18} />}
            </button>
          </div>
          {(conflict || modelMissing || missingRole) && (
            <div className="cc-v2-error" role="status">
              {conflict
                ? "请选择有效的输出尺寸"
                : missingRole
                  ? `请添加${missingRole.label}`
                  : "请选择可用模型"}
            </div>
          )}
        </>
      )}
    </div>
  );
}
