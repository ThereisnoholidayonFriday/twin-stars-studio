import { Check, Copy, Image as ImageIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Thumb } from "./Workspace";
import type { Dispatch } from "./Workspace";
import type { Plan, Project, Slot } from "./types";

function CopyPrompt({ text }: { text: string }) {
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
            await navigator.clipboard.writeText(text);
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
        const source =
          s.referenceIds.find(
            (id) => project.files.find((f) => f.id === id)?.role === "product",
          ) || s.referenceIds[0];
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
                  alt="产品原图依据"
                />
              ) : (
                <ImageIcon size={22} />
              )}
              <b>{String(i + 1).padStart(2, "0")}</b>
              <small>产品依据</small>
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
  const previewPlan = { ...plan, ...direction };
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
              <p>{d.style}</p>
            </details>
            <p className="direction-reason">
              <strong>为什么采用这个方向</strong>
              {d.reason ||
                "这份已有方案未单独填写风格依据。可在对话中要求补充，保留原方案内容。"}
            </p>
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
        text={slot.prompt}
      />
      <div className="plan-sample">
        <Check size={15} />
        <details>
          <summary>
            代表样图 ·{" "}
            {
              previewPlan.slots.find((s) => s.id === previewPlan.sampleSlotId)
                ?.title
            }
          </summary>
          <p>{previewPlan.sampleReason}</p>
        </details>
      </div>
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
