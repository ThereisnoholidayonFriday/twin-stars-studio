import { modelIsImage } from "../modelApi";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check, Languages, X } from "lucide-react";
import { OUTPUT_RATIOS, chooseOutputRatio } from "../canvasNodeUI";
import {
  getOperation,
  supportsOperationModel,
  type OperationId,
  type OperationParam,
} from "../canvasOperations";
import type { ModelConfig } from "../types";
import "./CanvasFields.css";

export type OutputValue = {
  sizeMode: "auto" | "original" | "ratio" | "custom";
  ratio: string;
  width: number;
  height: number;
  resolution: "original" | "1K" | "2K" | "4K";
  count: number;
};
export function CanvasModelPicker({
  operation,
  params,
  models,
  modelId,
  onChange,
}: {
  operation: OperationId;
  params: Record<string, unknown>;
  models: ModelConfig[];
  modelId: string;
  onChange: (id: string) => void;
}) {
  const compatible = models.filter(
    (model) =>
      supportsOperationModel(operation, model.capabilities, params) &&
      (!["prompt-reverse", "prompt-edit"].includes(operation) ||
        !modelIsImage(model)),
  );
  return (
    <label className="cf-model-picker" title="模型">
      <select
        aria-label="执行模型"
        value={compatible.some((model) => model.id === modelId) ? modelId : ""}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">选择模型</option>
        {compatible.map((model) => (
          <option key={model.id} value={model.id}>
            {model.name}
          </option>
        ))}
      </select>
      <ChevronDown size={10} />
    </label>
  );
}
export function CanvasOutputSettings({
  value,
  onChange,
  showSize = true,
  showResolution = true,
  showCount = false,
}: {
  value: OutputValue;
  onChange: (patch: Partial<OutputValue>) => void;
  showSize?: boolean;
  showResolution?: boolean;
  showCount?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const label = [
    showSize
      ? value.sizeMode === "auto"
        ? "Auto"
        : value.sizeMode === "original"
          ? "Auto"
          : value.sizeMode === "custom"
            ? `${value.width}×${value.height}`
            : value.ratio
      : "",
    showResolution && value.sizeMode !== "custom"
      ? value.resolution === "original"
        ? "2K"
        : value.resolution
      : "",
    showCount ? `${value.count}张` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (
        !panel.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (!showSize && !showResolution && !showCount) return null;
  return (
    <>
      <button
        ref={trigger}
        className="cf-output-trigger nodrag nopan"
        title="比例、分辨率和数量"
        aria-label="输出设置"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          const rect = trigger.current!.getBoundingClientRect();
          const height = showSize ? 390 : 200;
          setPosition({
            left: Math.max(12, Math.min(rect.left, window.innerWidth - 324)),
            top: Math.max(
              12,
              Math.min(rect.bottom + 8, window.innerHeight - height - 16),
            ),
          });
          setOpen(!open);
        }}
      >
        {label || "输出"}
        <ChevronDown size={11} />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="cf-output-panel nodrag nopan nowheel"
            style={position}
            role="dialog"
            aria-label="输出设置面板"
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <header>
              <strong>输出设置</strong>
              <button aria-label="关闭输出设置" onClick={() => setOpen(false)}>
                <X size={14} />
              </button>
            </header>
            {showSize && (
              <>
                <div className="cf-label">画幅</div>
                <div className="cf-ratio-grid">
                  <button
                    className={
                      ["auto", "original"].includes(value.sizeMode)
                        ? "active"
                        : ""
                    }
                    title="跟随参考原图比例"
                    onClick={() =>
                      onChange({
                        sizeMode: "auto",
                        resolution:
                          value.resolution === "original"
                            ? "2K"
                            : value.resolution,
                      })
                    }
                  >
                    Auto
                  </button>
                  {OUTPUT_RATIOS.map((ratio) => (
                    <button
                      key={ratio}
                      className={
                        value.sizeMode === "ratio" && value.ratio === ratio
                          ? "active"
                          : ""
                      }
                      onClick={() =>
                        onChange(chooseOutputRatio(ratio, value.resolution))
                      }
                    >
                      <i style={{ aspectRatio: ratio.replace(":", "/") }} />
                      {ratio}
                    </button>
                  ))}
                </div>
                <button
                  className={`cf-custom-toggle ${value.sizeMode === "custom" ? "active" : ""}`}
                  onClick={() => onChange({ sizeMode: "custom" })}
                >
                  自定义像素{value.sizeMode === "custom" && <Check size={12} />}
                </button>
                {value.sizeMode === "custom" && (
                  <div className="cf-custom-fields">
                    <label>
                      宽度
                      <input
                        aria-label="输出宽度"
                        type="number"
                        min={64}
                        max={16384}
                        value={value.width}
                        onChange={(event) =>
                          onChange({ width: Number(event.target.value) })
                        }
                      />
                    </label>
                    <span>×</span>
                    <label>
                      高度
                      <input
                        aria-label="输出高度"
                        type="number"
                        min={64}
                        max={16384}
                        value={value.height}
                        onChange={(event) =>
                          onChange({ height: Number(event.target.value) })
                        }
                      />
                    </label>
                    <small>px</small>
                  </div>
                )}
              </>
            )}
            {showResolution && value.sizeMode !== "custom" && (
              <>
                <div className="cf-label">分辨率</div>
                <div className="cf-segment">
                  {(["1K", "2K", "4K"] as const).map((resolution) => (
                    <button
                      key={resolution}
                      aria-pressed={
                        (value.resolution === "original"
                          ? "2K"
                          : value.resolution) === resolution
                      }
                      className={
                        (value.resolution === "original"
                          ? "2K"
                          : value.resolution) === resolution
                          ? "active"
                          : ""
                      }
                      onClick={() =>
                        onChange({
                          resolution,
                          ...(value.sizeMode === "original"
                            ? { sizeMode: "auto" as const }
                            : {}),
                        })
                      }
                    >
                      {resolution}
                    </button>
                  ))}
                </div>
              </>
            )}
            {showCount && (
              <>
                <div className="cf-label">图片数量</div>
                <div className="cf-segment">
                  {[1, 2, 3, 4].map((count) => (
                    <button
                      key={count}
                      className={value.count === count ? "active" : ""}
                      aria-pressed={value.count === count}
                      onClick={() => onChange({ count })}
                    >
                      {count}张
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

export function CanvasTextTools({
  prompt,
  language,
  onLanguage,
  onTranslate,
}: {
  prompt: string;
  language: string;
  onLanguage: (language: string) => void;
  onTranslate: (language: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [target, setTarget] = useState("English");
  const languages = [
    "简体中文",
    "繁体中文",
    "English",
    "日本語",
    "한국어",
    "Deutsch",
    "Français",
    "Español",
    "无文字",
  ];
  return (
    <div className="cf-text-tools nodrag nopan">
      <button
        className="cf-icon"
        aria-label="文本与翻译"
        title="文本与提示词翻译"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Languages size={15} />
      </button>
      {open && (
        <div
          className="cf-text-panel"
          role="dialog"
          aria-label="文本与翻译设置"
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <header>
            文本
            <button aria-label="关闭文本设置" onClick={() => setOpen(false)}>
              <X size={13} />
            </button>
          </header>
          <label>
            图内文案语种
            <select
              aria-label="图内文案语种"
              value={language}
              onChange={(event) => onLanguage(event.target.value)}
            >
              {[...new Set([language, ...languages])].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            提示词翻译为
            <select
              aria-label="提示词翻译目标"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            >
              {languages
                .filter((name) => name !== "无文字")
                .map((name) => (
                  <option key={name}>{name}</option>
                ))}
            </select>
          </label>
          <button
            className="cf-translate"
            disabled={!prompt.trim()}
            onClick={() => {
              onTranslate(target);
              setOpen(false);
            }}
          >
            创建翻译任务
          </button>
        </div>
      )}
    </div>
  );
}

export function OperationFields({
  operation,
  params,
  onChange,
  fields,
}: {
  operation: OperationId;
  params: Record<string, unknown>;
  onChange: (params: Record<string, unknown>) => void;
  fields?: OperationParam[];
}) {
  return (
    <div className="cf-operation-fields">
      {(fields || getOperation(operation).params)
        .filter((param) => param.key !== "count" || operation === "detail")
        .map((param) => {
          const value = params[param.key] ?? param.default;
          const set = (next: unknown) =>
            onChange({ ...params, [param.key]: next });
          return (
            <label
              className={`cf-param cf-param-${param.type}`}
              key={param.key}
            >
              <span>{param.label}</span>
              {param.type === "select" ? (
                <select
                  aria-label={param.label}
                  value={String(value)}
                  onChange={(event) => set(event.target.value)}
                >
                  {param.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : param.type === "toggle" ? (
                <input
                  type="checkbox"
                  aria-label={param.label}
                  checked={!!value}
                  onChange={(event) => set(event.target.checked)}
                />
              ) : param.type === "range" ? (
                <div className="cf-range">
                  <input
                    aria-label={param.label}
                    type="range"
                    min={param.min}
                    max={param.max}
                    step={param.step}
                    value={Number(value)}
                    onChange={(event) => set(Number(event.target.value))}
                  />
                  <output>
                    {String(value)}
                    {param.unit}
                  </output>
                </div>
              ) : (
                <input
                  aria-label={param.label}
                  type="number"
                  min={param.min}
                  max={param.max}
                  step={param.step}
                  value={Number(value)}
                  onChange={(event) => set(Number(event.target.value))}
                />
              )}
            </label>
          );
        })}
    </div>
  );
}
