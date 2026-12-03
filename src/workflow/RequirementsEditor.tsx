import { productionPrompt } from "../../server/productionPrompt.mjs";
import type { Plan, Project, Slot } from "./types";
import { Thumb } from "./Workspace";
import { CopyPrompt } from "./VisualPlan";
const presets = [
  [1600, 1600],
  [2000, 2000],
  [1464, 600],
  [600, 450],
];
const languages = {
  "en-US": "英语",
  "de-DE": "德语",
  "es-ES": "西班牙语",
  "fr-FR": "法语",
  "it-IT": "意大利语",
  "nl-NL": "荷兰语",
  "pt-PT": "葡萄牙语",
  "pl-PL": "波兰语",
  "sv-SE": "瑞典语",
  "zh-CN": "中文",
};
const ordinal =
  /^(?:图(?:位|片)?\s*)?(?:\d+|[一二三四五六七八九十]+)(?:号|[.、])?$/;
export function RequirementsEditor({
  plan,
  slot,
  project,
  editPlan,
  save,
  disabled,
}: {
  plan: Plan;
  slot: Slot;
  project: Project;
  editPlan: (plan: Plan) => void;
  save: () => void;
  disabled: boolean;
}) {
  const patch = (values: Partial<Slot>) =>
    editPlan({
      ...plan,
      slots: plan.slots.map((item) =>
        item.id === slot.id ? { ...item, ...values } : item,
      ),
    });
  const field = (key: keyof Slot, label: string, rows = 3) => (
    <label key={key}>
      {label}
      <textarea
        rows={rows}
        value={String(slot[key])}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  );
  const combined = (
    a: "purpose" | "scene",
    b: "sellingPoint" | "subject",
    label: string,
    marker: string,
  ) => (
    <label>
      {label}
      <textarea
        rows={5}
        value={`${slot[a]}\n\n${marker}${slot[b]}`}
        onChange={(e) => {
          const index = e.target.value.indexOf(marker);
          patch(
            index < 0
              ? { [a]: e.target.value }
              : {
                  [a]: e.target.value.slice(0, index).trimEnd(),
                  [b]: e.target.value.slice(index + marker.length),
                },
          );
        }}
      />
    </label>
  );
  const images = project.files.filter(
    (f) =>
      f.kind !== "output" &&
      f.mime.startsWith("image/") &&
      !f.deleted &&
      !f.archived &&
      !f.superseded,
  );
  const dimensions = `${slot.width}x${slot.height}`;
  return (
    <div className="requirements-form">
      <fieldset>
        <legend>整套风格与策划</legend>
        <label>
          共同风格
          <textarea
            rows={5}
            value={plan.style}
            onChange={(e) => editPlan({ ...plan, style: e.target.value })}
          />
        </label>
        <div className="required-note">
          {field("protection", "产品保护要求 · 必须遵守")}
        </div>
      </fieldset>
      <fieldset>
        <legend>当前画面</legend>
        {!ordinal.test(slot.title.trim()) && field("title", "画面标题", 2)}
        {combined("purpose", "sellingPoint", "图片卖点与依据", "卖点依据：")}
        {combined("scene", "subject", "场景与主体位置", "主体位置：")}
        {field("copy", "图内文案（留空表示不加文字）")}
      </fieldset>
      <fieldset>
        <legend>画幅尺寸</legend>
        <div className="two-fields">
          <label>
            预置尺寸
            <select
              value={
                presets.some(([w, h]) => `${w}x${h}` === dimensions)
                  ? dimensions
                  : "custom"
              }
              onChange={(e) => {
                if (e.target.value !== "custom") {
                  const [width, height] = e.target.value.split("x").map(Number);
                  patch({ width, height });
                }
              }}
            >
              <option value="custom">
                自定义 · {slot.width} × {slot.height}
              </option>
              {presets.map(([w, h]) => (
                <option key={`${w}x${h}`} value={`${w}x${h}`}>
                  {w} × {h}
                </option>
              ))}
            </select>
          </label>
          <label>
            比例
            <select
              value=""
              onChange={(e) => {
                const [w, h] = e.target.value.split(":").map(Number);
                patch({
                  height: Math.max(
                    64,
                    Math.min(16384, Math.round((slot.width * h) / w)),
                  ),
                });
              }}
            >
              <option value="">选择比例</option>
              {["1:1", "4:3", "3:4", "16:9", "9:16", "2:1", "61:25"].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
        </div>
        <details>
          <summary>
            自定义宽高 · {slot.width} × {slot.height}
          </summary>
          <div className="two-fields">
            {(["width", "height"] as const).map((key) => (
              <label key={key}>
                {key === "width" ? "宽度" : "高度"}
                <input
                  type="number"
                  min={64}
                  max={16384}
                  value={slot[key]}
                  onChange={(e) => patch({ [key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
        </details>
      </fieldset>
      <fieldset>
        <legend>图片参考 · 点选或取消</legend>
        <div
          className="requirement-references"
          tabIndex={0}
          aria-label="横向图片参考"
        >
          {images.map((file) => (
            <button
              type="button"
              key={file.id}
              aria-pressed={slot.referenceIds.includes(file.id)}
              aria-label={`参考图 ${file.label || file.name}`}
              onClick={() =>
                patch({
                  referenceIds: slot.referenceIds.includes(file.id)
                    ? slot.referenceIds.filter((id) => id !== file.id)
                    : [...slot.referenceIds, file.id],
                })
              }
            >
              <Thumb
                projectId={project.id}
                fileId={file.id}
                alt={file.label || file.name}
              />
              <small title={file.label || file.name}>
                {file.label || file.name}
              </small>
              <span>
                {slot.referenceIds.includes(file.id) ? "已选择" : "选择参考"}
              </span>
            </button>
          ))}
        </div>
        {!images.length && (
          <p className="muted">上传产品图或参考图后可在这里选择。</p>
        )}
      </fieldset>
      <details>
        <summary>可选设置 · 镜头、构图、光线与语言</summary>
        {field("camera", "镜头")}
        {field("composition", "构图")}
        {field("lighting", "光线")}
        <label>
          文案语言
          <select
            value={slot.language}
            onChange={(e) => patch({ language: e.target.value })}
          >
            {!Object.hasOwn(languages, slot.language) && (
              <option value={slot.language}>{slot.language}</option>
            )}
            {Object.entries(languages).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </details>
      <details>
        <summary>代表样图设置</summary>
        <label>
          代表图位
          <select
            value={plan.sampleSlotId}
            onChange={(e) =>
              editPlan({ ...plan, sampleSlotId: e.target.value })
            }
          >
            {plan.slots.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          选择原因
          <textarea
            value={plan.sampleReason}
            onChange={(e) =>
              editPlan({ ...plan, sampleReason: e.target.value })
            }
          />
        </label>
      </details>
      <fieldset>
        <legend>完整提示词</legend>
        {field("prompt", "可编辑并复制", 8)}
        <CopyPrompt text={productionPrompt(slot, plan.style)} />
      </fieldset>
      <button
        className="primary sticky-save"
        disabled={disabled}
        onClick={save}
      >
        保存图需新版本
      </button>
    </div>
  );
}
