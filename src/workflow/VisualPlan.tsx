import { productionPrompt } from "../../server/productionPrompt.mjs";
import { copyText, ReadableText } from "./interaction";
import { Check, Copy, Image as ImageIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Thumb } from "./Workspace";
import type { Dispatch } from "./Workspace";
import type { Plan, Project, Slot } from "./types";

export function CopyPrompt({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 2500);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <div className="plan-prompt-actions">
      <button
        type="button"
        disabled={!text}
        aria-label="复制完整提示词"
        onClick={async () => {
          try {
            await copyText(text);
            setStatus("已复制");
          } catch {
            setStatus("复制失败，请在下方展开并手动复制");
          }
        }}
      >
        {status === "已复制" ? <Check size={14} /> : <Copy size={14} />}
        复制提示词
      </button>
      <span role="status">{status}</span>
    </div>
  );
}

export function PlanFrames({
  plan,
  project,
  slotId,
  onSelect,
}: {
  plan: Plan;
  project: Project;
  slotId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="plan-frames" aria-label="横向图位概览" tabIndex={0}>
      {plan.slots.map((s, i) => {
        const generated = [...project.run.jobs]
          .reverse()
          .find(
            (j) =>
              j.slotId === s.id &&
              j.status === "completed" &&
              j.fileId &&
              j.signature === project.signatures[s.id] &&
              (!plan.activeDirectionId ||
                plan.activeDirectionId === project.plan?.activeDirectionId),
          );
        const source =
          generated?.fileId ||
          s.referenceIds.find(
            (id) => project.files.find((f) => f.id === id)?.role === "product",
          ) ||
          s.referenceIds[0];
        return (
          <button
            type="button"
            className={slotId === s.id ? "selected" : ""}
            aria-pressed={slotId === s.id}
            key={s.id}
            onClick={() => onSelect(s.id)}
          >
            <div className="plan-frame">
              {source ? (
                <Thumb
                  projectId={project.id}
                  fileId={source}
                  alt={generated ? "实际生成效果" : "产品原图依据"}
                />
              ) : (
                <ImageIcon size={22} />
              )}
              <b>{String(i + 1).padStart(2, "0")}</b>
              <small>{generated ? "实际生成" : "产品依据"}</small>
            </div>
            <strong title={s.title}>{s.title}</strong>
            <small>
              {s.width} × {s.height}
              {s.id === plan.sampleSlotId ? " · 样图" : ""}
            </small>
          </button>
        );
      })}
    </div>
  );
}
export function SlotSummary({ slot }: { slot: Slot }) {
  return (
    <section className="plan-summary">
      <h3>{slot.title}</h3>
      <dl>
        <div>
          <dt>画面要表达什么</dt>
          <dd>{slot.purpose}</dd>
        </div>
        <div>
          <dt>场景与构图</dt>
          <dd>
            {slot.scene}
            <br />
            {slot.composition}
          </dd>
        </div>
        <div>
          <dt>文案</dt>
          <dd>{slot.copy || "无图内文字"}</dd>
        </div>
      </dl>
      <div className="spec-line">
        <span>
          {slot.width} × {slot.height}
        </span>
        <span>{slot.language}</span>
      </div>
    </section>
  );
}
export function VisualPlan({
  project,
  slotId,
  setSlotId,
  act,
  busy,
}: {
  project: Project;
  slotId: string;
  setSlotId: (id: string) => void;
  act: Dispatch;
  busy: boolean;
}) {
  const plan = project.plan!;
  const [previewId, setPreviewId] = useState(
    plan.activeDirectionId || "current",
  );
  useEffect(
    () => setPreviewId(plan.activeDirectionId || "current"),
    [project.id, plan.activeDirectionId],
  );
  const directions = plan.directions?.length
    ? plan.directions
    : [
        {
          id: "current",
          title: "本次视觉方向",
          style: plan.style,
          reason: plan.styleReason,
          slots: plan.slots,
          sampleSlotId: plan.sampleSlotId,
          sampleReason: plan.sampleReason,
        },
      ];
  const direction = directions.find((d) => d.id === previewId) || directions[0];
  const isCurrent =
    !plan.directions?.length || direction.id === plan.activeDirectionId;
  const previewPlan = {
    ...plan,
    ...direction,
    activeDirectionId: plan.directions?.length
      ? direction.id
      : plan.activeDirectionId,
  };
  const sample = isCurrent
    ? [...project.run.jobs]
        .reverse()
        .find(
          (j) =>
            j.slotId === previewPlan.sampleSlotId &&
            j.signature === project.signatures[j.slotId],
        )
    : undefined;
  const slot =
    previewPlan.slots.find((s) => s.id === slotId) || previewPlan.slots[0];
  return (
    <div className="visual-plan">
      <header>
        <h2>制作方案</h2>
        <span>
          {directions.length} 个方向 · {plan.slots.length} 张图
        </span>
      </header>
      {directions.length > 1 && (
        <div className="direction-tabs" aria-label="预览方案方向">
          {directions.map((d, i) => (
            <button
              type="button"
              key={d.id}
              aria-pressed={direction.id === d.id}
              onClick={() => setPreviewId(d.id)}
            >
              方向 {i + 1}
              {d.id === plan.activeDirectionId ? " · 当前" : ""}
            </button>
          ))}
        </div>
      )}
      <div className="direction-strip" aria-label="方案方向">
        {[direction].map((d) => (
          <article
            className={
              "direction-card " +
              (!plan.directions?.length || d.id === plan.activeDirectionId
                ? "selected"
                : "")
            }
            key={d.id}
          >
            <h3>
              {directions.length > 1
                ? `方向 ${directions.indexOf(d) + 1} · `
                : ""}
              {d.title}
            </h3>
            <details>
              <summary>查看风格说明</summary>
              <ReadableText text={d.style} />
            </details>
            <div className="direction-reason">
              <strong>为什么采用这个方向</strong>
              <ReadableText
                text={
                  d.reason ||
                  "这份已有方案未单独填写风格依据。可在对话中要求补充，保留原方案内容。"
                }
              />
            </div>
            {plan.directions?.length ? (
              <button
                disabled={busy || d.id === plan.activeDirectionId}
                onClick={() =>
                  void act("plan.selectDirection", {
                    directionId: d.id,
                    signature: project.planSignature,
                  }).catch(() => {})
                }
              >
                {d.id === plan.activeDirectionId ? (
                  <>
                    <Check size={13} />
                    当前方向
                  </>
                ) : (
                  "选择此方向"
                )}
              </button>
            ) : null}
          </article>
        ))}
      </div>
      <PlanFrames
        project={project}
        plan={previewPlan}
        slotId={slot.id}
        onSelect={setSlotId}
      />
      <SlotSummary slot={slot} />
      <CopyPrompt
        key={direction.id + slot.id + slot.prompt}
        text={productionPrompt(slot, previewPlan.style)}
      />
      <section className="sample-preview" aria-label="代表样图效果">
        <strong>
          代表样图 ·{" "}
          {
            previewPlan.slots.find((s) => s.id === previewPlan.sampleSlotId)
              ?.title
          }
        </strong>
        {sample?.fileId ? (
          <Thumb
            projectId={project.id}
            fileId={sample.fileId}
            alt="代表样图实际生成效果"
          />
        ) : (
          <div className="sample-empty">
            <ImageIcon size={24} />
            <span>
              {sample?.status === "failed"
                ? "样图生成失败"
                : busy && isCurrent
                  ? "任务正在执行"
                  : "尚未生成代表样图"}
            </span>
          </div>
        )}
        <ReadableText text={previewPlan.sampleReason} />
        {sample?.error && <p className="error">{sample.error}</p>}
        {!isCurrent ? (
          <p className="muted">先选择此方向，再确认生成代表样图。</p>
        ) : (
          !sample?.fileId && (
            <button
              className="primary"
              disabled={
                busy ||
                !!project.planIssues.length ||
                !!project.run.gaps.length ||
                project.run.mode === "documents" ||
                ["unknown", "recoverable", "submitting", "checking"].includes(
                  sample?.status || "",
                )
              }
              onClick={() =>
                void act("task.confirmPlan", {
                  signature: project.planSignature,
                }).catch(() => {})
              }
            >
              {sample?.status === "failed"
                ? "重新生成代表样图"
                : "确认方案并生成代表样图"}
            </button>
          )
        )}
      </section>
      <details className="plan-advanced">
        <summary>提示词与制作细节</summary>
        <dl>
          {(
            [
              ["sellingPoint", "卖点依据"],
              ["subject", "主体位置"],
              ["camera", "镜头"],
              ["lighting", "光线"],
              ["style", "风格"],
              ["color", "颜色"],
              ["protection", "产品保护"],
              ["prompt", "完整提示词"],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{slot[key]}</dd>
            </div>
          ))}
        </dl>
        <h4>检查要点</h4>
        <ul>
          {slot.checks.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
        <h4>参考与来源</h4>
        <ul>
          {[...new Set([...slot.referenceIds, ...slot.sourceIds])].map((id) => (
            <li key={id}>
              {project.files.find((f) => f.id === id)?.label ||
                project.files.find((f) => f.id === id)?.name ||
                "来源未找到"}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
