import { useConfirm } from "./LifecycleControls";
import { activeAssets, projectIsBusy } from "../lifecycle";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Trash2,
  Check,
  Grid2X2,
  Pencil,
  Plus,
  Upload,
  X,
} from "lucide-react";
import type { Asset, DesignSet, WorkbenchProps } from "../types";
import {
  designDirections,
  projectSets,
  selectedDirections,
  selectDirections,
  queueDesignSet,
  setTaskStatus,
} from "../designSets";
import { importImage, uid } from "../utils";
import "./DesignSetsPanel.css";
import ProductionBoard, { type ProductionBoardProps } from './ProductionBoard';
import SkillRunPanel from './SkillRunPanel';
type Props = Pick<
  WorkbenchProps,
  "project" | "onChange" | "onEdit" | "onCanvas" | "onNotify"
> & { section: "directions" | "samples" | "production"; onNext: () => void };
export default function DesignSetsPanel(props: Props & Pick<ProductionBoardProps, 'onPlan' | 'onMake' | 'onReviewWithAgent'> & { models?: WorkbenchProps['models'] }) {
  return props.project.workflowDemo ? <LegacyDesignSetsPanel {...props}/> : props.project.skillRunId ? <SkillRunPanel project={props.project} models={props.models || []} onChange={props.onChange} worksOnly/> : <ProductionBoard {...props}/>;
}
function LegacyDesignSetsPanel({
  project,
  onChange,
  onEdit,
  onCanvas,
  onNotify,
  section,
  onNext,
}: Props) {
  const confirm = useConfirm();
  const [picker, setPicker] = useState<string | null>(null);
  const [compare, setCompare] = useState<Asset | null>(null);
  const [uploading, setUploading] = useState(false);
  const [directionFilter, setDirectionFilter] = useState("all");
  const latest = useRef(project);
  latest.current = project;
  const ids = selectedDirections(project),
    sets = projectSets(project);
  const visibleIds =
    section === "production"
      ? [
          ...new Set([
            ...ids,
            ...sets
              .filter((s) => project.tasks.some((t) => t.designSetId === s.id))
              .map((s) => s.directionId),
          ]),
        ]
      : ids;
  const updateSet = (id: string, patch: Partial<DesignSet>) =>
    onChange({
      designSets: sets.map((set) =>
        set.id === id ? { ...set, ...patch } : set,
      ),
    });
  const sampleFor = (set: DesignSet) =>
    project.assets.find((asset) => asset.id === set.sampleAssetId);
  const addSet = (directionId: string) =>
    onChange({
      designSets: [
        ...sets,
        {
          id: uid("set"),
          directionId,
          name: `套图 ${sets.filter((s) => s.directionId === directionId).length + 1}`,
          assetIds: [],
          styleConfirmed: false,
        },
      ],
    });
  async function upload(file: File, set: DesignSet) {
    setUploading(true);
    try {
      const asset = await importImage(file);
      const current = latest.current;
      if (current.id !== project.id) return;
      onChange({
        assets: [...current.assets, asset],
        designSets: projectSets(current).map((s) =>
          s.id === set.id
            ? { ...s, sampleAssetId: asset.id, styleConfirmed: false }
            : s,
        ),
      });
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  async function removeSet(set: DesignSet) {
    if (
      !(await confirm({
        title: "删除套图？",
        description:
          "“" +
          set.name +
          "”及其任务记录将删除，已生成的图片仍保留在素材库。此操作无法撤销。",
        confirmLabel: "删除套图",
      }))
    )
      return;
    const p = latest.current;
    if (uploading || projectIsBusy(p)) {
      onNotify("请先停止或暂停任务，再删除套图。");
      return;
    }
    onChange({
      designSets: projectSets(p).filter((s) => s.id !== set.id),
      tasks: p.tasks.filter((t) => t.designSetId !== set.id),
    });
    setPicker(null);
    onNotify("套图已删除，图片保留在素材库。");
  }
  function start(id: string) {
    try {
      onChange({ tasks: queueDesignSet(project, id) });
    } catch (e) {
      onNotify((e as Error).message);
    }
  }
  const old = compare?.parentId
    ? project.assets.find((asset) => asset.id === compare.parentId)
    : undefined;
  return (
    <section className="ds-panel">
      <header className="ds-heading">
        <h2>
          {section === "directions"
            ? "视觉方案"
            : section === "samples"
              ? "样图与风格"
              : "批量制作"}
        </h2>
        {section === "directions" ? (
          <button
            className="button secondary"
            onClick={() =>
              onChange(
                selectDirections(
                  project,
                  ids.length === 3 ? [] : designDirections.map((d) => d.id),
                ),
              )
            }
          >
            {ids.length === 3 ? "取消全选" : "三个都选"}
          </button>
        ) : (
          <span className="ds-subtle">
            {visibleIds.length} 个方案 ·{" "}
            {sets.filter((s) => visibleIds.includes(s.directionId)).length} 套图
          </span>
        )}
      </header>
      {section === "directions" ? (
        <>
          <div className="ds-directions">
            {designDirections.map((d) => (
              <button
                key={d.id}
                className={ids.includes(d.id) ? "selected" : ""}
                aria-pressed={ids.includes(d.id)}
                onClick={() =>
                  onChange(
                    selectDirections(
                      project,
                      ids.includes(d.id)
                        ? ids.filter((id) => id !== d.id)
                        : [...ids, d.id],
                    ),
                  )
                }
              >
                <span>
                  {d.id}
                  <i>{ids.includes(d.id) && <Check size={14} />}</i>
                </span>
                <h3>{d.name}</h3>
                <p>{d.description}</p>
              </button>
            ))}
          </div>
          <div className="ds-footer">
            <span className="ds-subtle">
              方案为内置示例，可分别制作多套图。
            </span>
            <button
              className="button primary"
              disabled={!ids.length}
              onClick={() => {
                onChange({ outlineConfirmed: true });
                onNext();
              }}
            >
              确认 {ids.length} 个方案 <ArrowRight size={14} />
            </button>
          </div>
        </>
      ) : (
        <>
          {visibleIds.length > 1 && (
            <nav className="ds-filters" aria-label="按方案筛选套图">
              {["all", ...visibleIds].map((id) => (
                <button
                  key={id}
                  className={directionFilter === id ? "active" : ""}
                  onClick={() => setDirectionFilter(id)}
                >
                  {id === "all"
                    ? "全部方案"
                    : `${id} · ${sets.filter((s) => s.directionId === id).length} 套`}
                </button>
              ))}
            </nav>
          )}
          {!ids.length && (
            <div className="ds-empty">请先在视觉方向选择方案。</div>
          )}
          {designDirections
            .filter(
              (d) =>
                visibleIds.includes(d.id) &&
                (directionFilter === "all" || directionFilter === d.id),
            )
            .map((d) => (
              <div className="ds-direction-group" key={d.id}>
                <header>
                  <div>
                    <span>{d.id}</span>
                    <h3>{d.name}</h3>
                  </div>
                  <button
                    className="button secondary"
                    onClick={() => addSet(d.id)}
                  >
                    <Plus size={13} />
                    新建套图
                  </button>
                </header>
                {sets
                  .filter((s) => s.directionId === d.id)
                  .map((set) => {
                    const sample = sampleFor(set),
                      tasks = project.tasks.filter(
                        (t) => t.designSetId === set.id,
                      ),
                      running = tasks.some((t) =>
                        ["running", "queued"].includes(t.status),
                      ),
                      paused = tasks.some((t) => t.status === "paused");
                    return (
                      <article className="ds-set" key={set.id}>
                        <div className="ds-set-heading">
                          <input
                            maxLength={200}
                            aria-label={`${d.id}套图名称`}
                            value={set.name}
                            onChange={(e) =>
                              updateSet(set.id, { name: e.target.value })
                            }
                          />
                          <button
                            className="icon-button"
                            disabled={uploading || running}
                            title="删除套图"
                            aria-label={`删除套图 ${set.name}`}
                            onClick={() => void removeSet(set)}
                          >
                            <Trash2 size={14} />
                          </button>
                          <span className="ds-subtle">
                            {set.styleConfirmed ? "风格已确认" : "待确认风格"}
                          </span>
                        </div>
                        <div className="ds-sample-row">
                          {sample ? (
                            <button
                              className="ds-image"
                              onClick={() => onEdit(sample)}
                            >
                              <img src={sample.url} alt={sample.name} />
                            </button>
                          ) : (
                            <button
                              className="ds-image ds-placeholder"
                              onClick={() => setPicker(set.id)}
                            >
                              <Plus size={22} />
                              <span>选择样图</span>
                            </button>
                          )}
                          <div className="ds-sample-tools">
                            <div className="ds-actions">
                              <button
                                className="button secondary"
                                onClick={() => setPicker(set.id)}
                              >
                                选择图片
                              </button>
                              <label className="button secondary">
                                <Upload size={13} />
                                {uploading ? "导入中" : "上传图片"}
                                <input
                                  type="file"
                                  accept="image/*"
                                  hidden
                                  disabled={uploading}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) void upload(f, set);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                            </div>
                            {sample && (
                              <>
                                <div className="ds-subtle">
                                  {sample.name} · V{sample.version}
                                </div>
                                <div className="ds-actions">
                                  <button
                                    className="button secondary"
                                    onClick={() => onEdit(sample)}
                                  >
                                    <Pencil size={13} />
                                    修改图片
                                  </button>
                                  <button
                                    className="button secondary"
                                    onClick={() => onCanvas(sample)}
                                  >
                                    <Grid2X2 size={13} />
                                    进入画布
                                  </button>
                                  <button
                                    className="button secondary"
                                    disabled={!sample.parentId}
                                    onClick={() => setCompare(sample)}
                                  >
                                    前后对比
                                  </button>
                                </div>
                              </>
                            )}
                            <button
                              className={`button ${set.styleConfirmed ? "secondary" : "primary"}`}
                              disabled={!sample}
                              onClick={() =>
                                updateSet(set.id, {
                                  styleConfirmed: !set.styleConfirmed,
                                })
                              }
                            >
                              {set.styleConfirmed ? (
                                <>
                                  <Check size={13} />
                                  已确定风格
                                </>
                              ) : (
                                "确定此套风格"
                              )}
                            </button>
                          </div>
                        </div>
                        {section === "production" && (
                          <>
                            <div className="ds-queue-head">
                              <span className="ds-subtle">
                                {
                                  tasks.filter((t) => t.status === "completed")
                                    .length
                                }{" "}
                                / {tasks.length} 张 · 演示队列
                              </span>
                              <div className="ds-actions">
                                {!tasks.length ? (
                                  <button
                                    className="button primary"
                                    disabled={!set.styleConfirmed}
                                    onClick={() => start(set.id)}
                                  >
                                    启动此套演示
                                  </button>
                                ) : (
                                  <>
                                    {running && (
                                      <button
                                        className="button secondary"
                                        onClick={() =>
                                          onChange({
                                            tasks: setTaskStatus(
                                              project.tasks,
                                              set.id,
                                              "paused",
                                            ),
                                          })
                                        }
                                      >
                                        暂停此套
                                      </button>
                                    )}
                                    {paused && (
                                      <button
                                        className="button secondary"
                                        onClick={() =>
                                          onChange({
                                            tasks: setTaskStatus(
                                              project.tasks,
                                              set.id,
                                              "queued",
                                            ),
                                          })
                                        }
                                      >
                                        继续此套
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                            {tasks.map((task) => {
                              const asset = project.assets.find(
                                (a) => a.id === task.assetId,
                              );
                              return (
                                <div className="ds-task" key={task.id}>
                                  {asset && (
                                    <button onClick={() => onEdit(asset)}>
                                      <img src={asset.url} alt={asset.name} />
                                    </button>
                                  )}
                                  <div>
                                    <strong>{task.name}</strong>
                                    <progress value={task.progress} max={100} />
                                    <span>
                                      {
                                        {
                                          queued: "排队中",
                                          running: "制作演示中",
                                          paused: "已暂停",
                                          completed: "演示完成",
                                          failed: "失败",
                                          cancelled: "已取消",
                                        }[task.status]
                                      }{" "}
                                      · {task.progress}%
                                      {task.error ? ` · ${task.error}` : ""}
                                    </span>
                                  </div>
                                  {task.status === "failed" && (
                                    <button
                                      className="button secondary"
                                      onClick={() =>
                                        onChange({
                                          tasks: project.tasks.map((t) =>
                                            t.id === task.id
                                              ? {
                                                  ...t,
                                                  status: "queued",
                                                  progress: 0,
                                                  error: undefined,
                                                  attempts: t.attempts + 1,
                                                }
                                              : t,
                                          ),
                                        })
                                      }
                                    >
                                      重试
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </>
                        )}
                      </article>
                    );
                  })}
              </div>
            ))}
          {section === "samples" && ids.length > 0 && (
            <div className="ds-footer">
              <span />
              <button className="button primary" onClick={onNext}>
                管理批量制作 <ArrowRight size={14} />
              </button>
            </div>
          )}
          {section === "production" && (
            <p className="ds-subtle">
              演示复制所选样图以预览队列；尚未调用模型生成。
            </p>
          )}
        </>
      )}
      {picker && (
        <div className="ds-modal-backdrop" onMouseDown={() => setPicker(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="选择样图"
            className="ds-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header>
              <h3>选择样图</h3>
              <button
                className="icon-button"
                aria-label="关闭图片选择"
                onClick={() => setPicker(null)}
              >
                <X size={18} />
              </button>
            </header>
            <div className="ds-picker">
              {activeAssets(project).map((asset) => (
                <button
                  key={asset.id}
                  onClick={() => {
                    updateSet(picker, {
                      sampleAssetId: asset.id,
                      styleConfirmed: false,
                    });
                    setPicker(null);
                  }}
                >
                  <img src={asset.url} alt={asset.name} />
                  <span>
                    {asset.name} · V{asset.version}
                  </span>
                </button>
              ))}
            </div>
            {!activeAssets(project).length && <p>还没有图片，请上传样图。</p>}
          </section>
        </div>
      )}
      {compare && old && (
        <div className="ds-modal-backdrop" onMouseDown={() => setCompare(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="图片前后对比"
            className="ds-modal ds-compare"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header>
              <h3>前后对比</h3>
              <button
                className="icon-button"
                aria-label="关闭对比"
                onClick={() => setCompare(null)}
              >
                <X size={18} />
              </button>
            </header>
            <div>
              {[old, compare].map((a, i) => (
                <figure key={a.id}>
                  <img src={a.url} alt={i ? "修改后" : "修改前"} />
                  <figcaption>
                    {i ? "修改后" : "修改前"} · V{a.version}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
