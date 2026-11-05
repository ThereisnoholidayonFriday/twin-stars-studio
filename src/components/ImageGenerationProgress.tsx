import { memo, useSyncExternalStore, type CSSProperties } from "react";
import {
  generationKey,
  getGenerationProgress,
  subscribeGenerationProgress,
  type GenerationProgress,
} from "../generationProgress";
import "./ImageGenerationProgress.css";

const labels: Record<GenerationProgress["stage"], string> = {
  queued: "等待生成",
  preparing: "准备图片",
  generating: "正在生成",
  receiving: "接收图片",
  completed: "生成完成",
  failed: "生成失败",
  stopped: "已停止",
};
const dots = Array.from(
  { length: 100 },
  (_, i) =>
    ({
      left: `${2 + (i % 10) * 10.6}%`,
      top: `${2 + Math.floor(i / 10) * 10.6}%`,
      "--dot-delay": `${-((i % 10) * 0.19 + Math.floor(i / 10) * 0.13)}s`,
    }) as CSSProperties,
);
export { generationKey };
export default memo(function ImageGenerationProgress({
  progressKey,
  label,
  aspectRatio = 1,
  fallback = "queued",
}: {
  progressKey: string;
  label?: string;
  aspectRatio?: number;
  fallback?: GenerationProgress["stage"];
}) {
  const value = useSyncExternalStore(
    (listener) => subscribeGenerationProgress(progressKey, listener),
    () => getGenerationProgress(progressKey),
    () => undefined,
  );
  const stage = value?.stage || fallback;
  const active = ["queued", "preparing", "generating", "receiving"].includes(
    stage,
  );
  // Only actual provider values use a percent. No timer-driven fabricated progress.
  const percent = value?.percent;
  const badge =
    percent === undefined
      ? stage === "queued"
        ? "0%"
        : stage === "completed"
          ? "100%"
          : stage === "failed"
            ? "失败"
            : stage === "stopped"
              ? "停止"
              : "···"
      : `${Math.round(percent)}%`;
  return (
    <div
      className={`image-generation-progress ${active ? "is-active" : "is-settled"}`}
      style={{ aspectRatio: Math.max(0.55, Math.min(1.8, aspectRatio)) }}
      aria-label={label || "图片生成进度"}
    >
      <div className="igp-dots" aria-hidden="true">
        {dots.map((style, i) => (
          <i key={i} style={style} />
        ))}
      </div>
      <div
        className="igp-percent"
        role="progressbar"
        aria-label="图片生成"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={
          percent ??
          (stage === "queued" ? 0 : stage === "completed" ? 100 : undefined)
        }
        aria-valuetext={
          percent === undefined
            ? labels[stage]
            : `${labels[stage]} ${Math.round(percent)}%`
        }
      >
        {badge}
      </div>
      <div className="igp-caption" role="status">
        <strong>{labels[stage]}</strong>
        {label && <span>{label}</span>}
        {active && stage !== "queued" && percent === undefined && (
          <small>等待模型返回</small>
        )}
      </div>
    </div>
  );
});
