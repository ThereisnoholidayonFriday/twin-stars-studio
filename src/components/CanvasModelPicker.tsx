import {
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { getOperation, type OperationId } from "../canvasOperations";
import { canvasModelSelectionIssue } from "../canvasModelSelection";
import type { ModelConfig } from "../types";

export default function CanvasModelPicker({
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
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const [position, setPosition] = useState({
    left: 12,
    top: 12,
    width: 420,
    maxHeight: 420,
    transform: "none",
  });
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const selected = models.find((model) => model.id === modelId);
  const rows = models.map((model) => ({
    model,
    issue: canvasModelSelectionIssue(model, operation, params),
  }));
  const filtered = rows.filter(({ model }) =>
    `${model.name} ${model.modelId} ${model.provider}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const close = (restore = false) => {
    setOpen(false);
    if (restore) trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const rect = trigger.current!.getBoundingClientRect();
    const width = Math.min(440, window.innerWidth - 24);
    const above = Math.max(0, rect.top - 20),
      below = Math.max(0, window.innerHeight - rect.bottom - 20);
    const upward = above > below;
    const maxHeight = Math.min(440, Math.max(above, below));
    setPosition({
      width,
      maxHeight,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      top: upward ? rect.top - 8 : rect.bottom + 8,
      transform: upward ? "translateY(-100%)" : "none",
    });
    search.current?.focus();
    const outside = (event: PointerEvent) => {
      if (
        !panel.current?.contains(event.target as Node) &&
        !trigger.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const reposition = () => setOpen(false);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    const choices = Array.from(
      panel.current?.querySelectorAll<HTMLButtonElement>(
        "[data-model-option]:not(:disabled)",
      ) || [],
    );
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const current = choices.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      const next =
        event.key === "ArrowDown"
          ? (current + 1) % choices.length
          : current <= 0
            ? choices.length - 1
            : current - 1;
      choices[next]?.focus();
    }
    if (event.key === "Enter" && event.target === search.current) {
      event.preventDefault();
      choices[0]?.click();
    }
    if (event.key === "Tab") {
      const controls = Array.from(
        panel.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input",
        ) || [],
      );
      if (event.shiftKey && event.target === controls[0]) {
        event.preventDefault();
        controls.at(-1)?.focus();
      } else if (!event.shiftKey && event.target === controls.at(-1)) {
        event.preventDefault();
        controls[0]?.focus();
      }
    }
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="cf-model-picker nodrag nopan"
        title={
          selected ? `${selected.name}\n${selected.modelId}` : "选择执行模型"
        }
        aria-label={`执行模型：${selected?.name || "未选择"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setQuery("");
          setOpen((value) => !value);
        }}
      >
        <span>{selected?.name || "选择模型"}</span>
        <ChevronDown size={12} />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={panelId}
            className="cf-model-panel nodrag nopan"
            style={position}
            role="dialog"
            aria-label="选择执行模型"
            onKeyDown={keyboard}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <strong>选择执行模型</strong>
                <small>
                  {getOperation(operation).label} · 全部 {models.length} 个 ·
                  可用 {rows.filter((row) => !row.issue).length} 个
                </small>
              </div>
              <button
                type="button"
                aria-label="关闭模型选择"
                onClick={() => close(true)}
              >
                <X size={16} />
              </button>
            </header>
            <label className="cf-model-search">
              <Search size={15} />
              <input
                ref={search}
                aria-label="搜索模型名称、ID 或服务商"
                placeholder="搜索名称、模型 ID 或服务商"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="cf-model-list">
              {[false, true].map((unavailable) => {
                const group = filtered.filter(
                  (row) => !!row.issue === unavailable,
                );
                return group.length ? (
                  <section
                    key={String(unavailable)}
                    aria-label={
                      unavailable ? "当前不可用模型" : "可用于当前功能"
                    }
                  >
                    <h4>
                      {unavailable
                        ? "当前不可用 · 原因见下方"
                        : "可用于当前功能"}
                    </h4>
                    {group.map(({ model, issue }) => (
                      <button
                        key={model.id}
                        type="button"
                        data-model-option
                        className={`cf-model-option ${model.id === modelId ? "is-selected" : ""}`}
                        disabled={!!issue}
                        aria-pressed={model.id === modelId}
                        onClick={() => {
                        if (model.id !== modelId) onChange(model.id);
                          close(true);
                        }}
                      >
                        <span className="cf-model-description">
                          <strong>{model.name}</strong>
                          <code>{model.modelId || "未填写模型 ID"}</code>
                          <small>
                            {model.provider || "自定义接口"}
                            {issue ? ` · ${issue}` : ""}
                          </small>
                        </span>
                        {model.id === modelId && <Check size={16} />}
                      </button>
                    ))}
                  </section>
                ) : null;
              })}
              {!filtered.length && (
                <p className="cf-model-empty">
                  {models.length
                    ? "没有匹配的模型，请尝试其他名称或模型 ID。"
                    : "尚未添加模型，请到“模型设置”添加接口。"}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
