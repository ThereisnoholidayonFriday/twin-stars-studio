import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Cpu,
  ImagePlus,
  Search,
  Settings2,
  X,
} from "lucide-react";
import type { ModelConfig, Persona } from "../types";
import { modelIsImage } from "../modelApi";
import { useProjectSessionVisibility } from "../projectActivity";
import "./ModelQuickPicker.css";

export default function ModelQuickPicker({
  models,
  personas,
  modelId,
  personaId,
  scope,
  disabled,
  onModel,
  onPersona,
  onScope,
  onSettings,
}: {
  models: ModelConfig[];
  personas: Persona[];
  modelId: string;
  personaId: string;
  scope: "current" | "team";
  disabled: boolean;
  onModel: (id: string) => void;
  onPersona: (id: string) => void;
  onScope: (scope: "current" | "team") => void;
  onSettings: () => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const root = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const visible = useProjectSessionVisibility();
  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.code === "KeyM" && !disabled) {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", outside);
    };
  }, [visible, open, disabled]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const rows = models.filter(
    (m) =>
      (category === "all" || (category === "image") === modelIsImage(m)) &&
      `${m.name} ${m.modelId} ${m.provider}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const name =
    models.find((m) => m.id === modelId)?.name ||
    personas.find((p) => p.id === personaId)?.name ||
    "选择模型";
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div className="model-quick-picker" ref={root}>
      <button
        type="button"
        className="model-quick-trigger"
        ref={trigger}
        disabled={disabled}
        aria-label="快捷选择模型"
        aria-expanded={open}
        title="快捷选择模型 · Ctrl+Alt+M"
        onClick={() => setOpen(!open)}
      >
        <Cpu size={15} />
        <span>{name}</span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <section
          className="model-quick-menu"
          role="dialog"
          aria-label="快捷调用模型"
        >
          <header>
            <strong>选择调用模型</strong>
            <button
              type="button"
              className="icon-button"
              aria-label="关闭模型选择"
              onClick={close}
            >
              <X size={15} />
            </button>
          </header>
          <div className="model-quick-search">
            <Search size={15} />
            <input
              ref={input}
              aria-label="搜索调用模型"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称或模型 ID"
            />
          </div>
          <div className="model-quick-tabs" role="group" aria-label="模型类型">
            {[
              ["all", "全部"],
              ["text", "对话"],
              ["image", "图片"],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={category === value}
                onClick={() => setCategory(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="model-quick-list">
            {rows.map((model) => (
              <button
                type="button"
                className="model-quick-row"
                key={model.id}
                disabled={
                  model.status === "demo" || !model.baseUrl || !model.modelId
                }
                aria-pressed={model.id === modelId}
                onClick={() => {
                  onModel(model.id);
                  close();
                }}
              >
                {modelIsImage(model) ? (
                  <ImagePlus size={17} />
                ) : (
                  <Cpu size={17} />
                )}
                <span>
                  <strong>{model.name}</strong>
                  <small>
                    {model.status === "demo"
                      ? "演示配置，请先配置接口"
                      : model.modelId || "尚未配置"}
                  </small>
                </span>
                {model.id === modelId && <Check size={15} />}
              </button>
            ))}
            {!rows.length && (
              <p className="model-quick-empty">没有匹配的模型</p>
            )}
            {!!personas.length && !query && category === "all" && (
              <details className="model-quick-personas">
                <summary>使用聊天身份</summary>
                {personas.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => {
                      onPersona(p.id);
                      close();
                    }}
                  >
                    {p.name}
                    <small>{p.role}</small>
                  </button>
                ))}
              </details>
            )}
          </div>
          <footer>
            <label>
              调用范围
              <select
                aria-label="调用范围"
                value={scope}
                onChange={(e) => onScope(e.target.value as "current" | "team")}
              >
                <option value="current">当前模型 + @提及</option>
                <option value="team">项目协作 + @提及</option>
              </select>
            </label>
            <button
              type="button"
              className="model-quick-settings"
              onClick={() => {
                close();
                onSettings();
              }}
            >
              <Settings2 size={14} />
              API 设置
            </button>
          </footer>
        </section>
      )}
    </div>
  );
}
