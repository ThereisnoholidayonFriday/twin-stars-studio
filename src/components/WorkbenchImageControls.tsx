import { useEffect, useRef, useState } from "react";
import { ChevronDown, ImagePlus, MessageCircle, X } from "lucide-react";
import {
  imageRatios,
  type WorkbenchImageSettings,
} from "../workbenchImageSettings";
import "./WorkbenchImageControls.css";
import { AUTO_SIZE_RULE } from '../imageSizing';

export default function WorkbenchImageControls({
  value,
  onChange,
  disabled,
  parametersOnly = false,
}: {
  value: WorkbenchImageSettings;
  onChange: (value: WorkbenchImageSettings) => void;
  disabled: boolean;
  parametersOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        summary.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  useEffect(() => {
    if (disabled || !value.enabled) setOpen(false);
  }, [disabled, value.enabled]);
  return (
    <div className="wb-image-controls" ref={root}>
      {!parametersOnly && <div className="wb-task-selector" role="group" aria-label="本次任务">
      <button type="button" className="wb-image-toggle" aria-pressed={!value.enabled} disabled={disabled} onClick={() => { onChange({ ...value, enabled: false }); setOpen(false); }}><MessageCircle size={16} /><span>对话</span></button>
      <button
        type="button"
        className="wb-image-toggle"
        aria-label="生成图片"
        aria-pressed={value.enabled}
        disabled={disabled}
        onClick={() => {
          onChange({ ...value, enabled: true });
          setOpen(true);
        }}
      >
        <ImagePlus size={16} />
        <span>生成图片</span>
      </button>
      </div>}
      {value.enabled && (
        <button
          ref={summary}
          type="button"
          className="wb-image-summary"
          aria-label="图片生成参数"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen(!open)}
        >
          {value.ratio === "auto" ? "Auto" : value.ratio} · {value.resolution} ·{" "}
          {value.count}张 <ChevronDown size={13} />
        </button>
      )}
      {open && value.enabled && (
        <div
          className="wb-image-popover"
          role="dialog"
          aria-label="图片生成参数"
        >
          <header>
            <strong>生成设置</strong>
            <button
              type="button"
              aria-label="关闭生成设置"
              onClick={() => {
                setOpen(false);
                summary.current?.focus();
              }}
            >
              <X size={16} />
            </button>
          </header>
          <fieldset>
            <legend>比例</legend>
            <div className="wb-image-ratios">
              {imageRatios.map((ratio) => {
                const [w, h] =
                  ratio === "auto" ? [1, 1] : ratio.split(":").map(Number);
                return (
                  <button
                    type="button"
                    key={ratio}
                    aria-label={ratio === "auto" ? "Auto 自动比例" : ratio}
                    title={ratio === 'auto' ? '优先提示词中的尺寸或比例，否则第一张参考图比例；结合所选分辨率。都没有时按提示词决定画幅。' : undefined}
                    aria-pressed={value.ratio === ratio}
                    onClick={() => onChange({ ...value, ratio })}
                  >
                    <span
                      className="wb-ratio-symbol"
                      aria-hidden="true"
                      style={{
                        width: (19 * w) / Math.max(w, h),
                        height: (19 * h) / Math.max(w, h),
                      }}
                    />
                    {ratio === "auto" ? "Auto" : ratio}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {value.ratio === 'auto' && <p className="wb-auto-size-guide">{AUTO_SIZE_RULE}</p>}
          <fieldset>
            <legend>清晰度</legend>
            <div className="wb-image-choices">
              {(["1K", "2K", "4K"] as const).map((resolution) => (
                <button
                  type="button"
                  key={resolution}
                  aria-pressed={value.resolution === resolution}
                  onClick={() => onChange({ ...value, resolution })}
                >
                  {resolution}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>生成数量</legend>
            <div className="wb-image-choices">
              {([1, 2, 3, 4] as const).map((count) => (
                <button
                  type="button"
                  key={count}
                  aria-pressed={value.count === count}
                  onClick={() => onChange({ ...value, count })}
                >
                  {count}张
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </div>
  );
}
