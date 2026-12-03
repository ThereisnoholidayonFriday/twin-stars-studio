import { useEffect, useState, useRef } from "react";
import type { Project } from "./types";

export async function copyText(text: string) {
  if (window.workflow?.copyText) {
    await window.workflow.copyText(text);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* Browser fallback. */
  }
  const previous = document.activeElement as HTMLElement | null;
  const input = document.createElement("textarea");
  input.value = text;
  input.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(input);
  input.select();
  try {
    if (!document.execCommand("copy")) throw new Error("复制未完成");
  } finally {
    input.remove();
    previous?.focus();
  }
}

// Render only a small, safe subset: no HTML and no external media or links.
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}
export function ReadableText({ text }: { text: string }) {
  const rows = text.split(/\r?\n/),
    elements = [];
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].trim();
    if (!line) continue;
    if (/^(?:[-*•]\s|\d+[.、)]\s)/.test(line)) {
      const items = [line];
      while (
        i + 1 < rows.length &&
        /^(?:[-*•]\s|\d+[.、)]\s)/.test(rows[i + 1].trim())
      )
        items.push(rows[++i].trim());
      elements.push(
        <ul key={i}>
          {items.map((item, n) => (
            <li key={n}>
              {inline(item.replace(/^(?:[-*•]\s|\d+[.、)]\s)/, ""))}
            </li>
          ))}
        </ul>,
      );
    } else if (
      /^#{1,6}\s/.test(line) ||
      (line.length < 32 && /[：:]$/.test(line))
    ) {
      elements.push(<h4 key={i}>{inline(line.replace(/^#{1,6}\s/, ""))}</h4>);
    } else elements.push(<p key={i}>{inline(line)}</p>);
  }
  return <div className="readable-text">{elements}</div>;
}

function elapsed(start: string, end: number) {
  const seconds = Math.max(0, Math.floor((end - Date.parse(start)) / 1000));
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分 ${seconds % 60} 秒`
    : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
export function TaskTiming({ project }: { project: Project }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!project.busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [project.busy]);
  const execution = project.run.execution,
    request = project.run.request;
  if (!execution?.at || (!project.busy && !execution.finishedAt)) return null;
  const phases: Record<string, string> = {
    queued: "排队等待",
    rate_limited: "服务商限流，等待重试（最多 2 次）",
    requesting: "等待模型响应",
    thinking: "模型处理中",
    receiving: "接收模型输出",
    preparing: "准备资料",
    generating: "生成图片",
  };
  return (
    <div className="task-timing">
      <span>
        {project.busy ? "本次已用" : "本次用时"}{" "}
        {elapsed(
          execution.at,
          execution.finishedAt ? Date.parse(execution.finishedAt) : now,
        )}
      </span>
      {project.busy && request && !request.finishedAt && (
        <span>
          {request.modelName} · {phases[request.stage] || "正在处理"} ·{" "}
          {elapsed(request.startedAt, now)}
          {request.retryAt && request.retryAt > now
            ? ` · 剩余 ${Math.floor(Math.ceil((request.retryAt - now) / 1000) / 60)} 分 ${Math.ceil((request.retryAt - now) / 1000) % 60} 秒`
            : ""}
          {request.outputCharacters
            ? ` · 已接收 ${request.outputCharacters} 字`
            : ""}
        </span>
      )}
    </div>
  );
}

export function ResizeHandle({
  width,
  onChange,
}: {
  width: number;
  onChange: (width: number) => void;
}) {
  const drag = useRef({ x: 0, width });
  return (
    <div
      className="rail-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="调整项目资料宽度"
      aria-valuemin={320}
      aria-valuemax={800}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      title="拖动调整宽度；方向键微调；双击恢复"
      onDoubleClick={() => onChange(400)}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight", "Home"].includes(e.key)) {
          e.preventDefault();
          onChange(
            e.key === "Home" ? 400 : width + (e.key === "ArrowLeft" ? 24 : -24),
          );
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag.current = { x: e.clientX, width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          onChange(drag.current.width + drag.current.x - e.clientX);
        }
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
      }}
    />
  );
}
