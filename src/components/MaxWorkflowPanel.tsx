import { Pause, Play, RotateCcw, Download } from "lucide-react";
import { useState } from "react";
import { saveOriginalImage } from "../imageDownloads";
import type { Project } from "../types";
import { maxInputKey, newMaxWorkflow } from "../maxWorkflow";
import "./MaxWorkflowPanel.css";
import ImageGenerationProgress from "./ImageGenerationProgress";
import { generationKey } from "../generationProgress";

export default function MaxWorkflowPanel({
  project,
  onChange,
  compact = false,
}: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  compact?: boolean;
}) {
  const flow = project.maxWorkflow;
  const [saveError, setSaveError] = useState("");
  const running = flow?.status === "running";
  return (
    <section
      className={`max-flow ${compact ? "max-flow-compact" : ""}`}
      aria-label="Max 自动流程"
    >
      <div className="max-flow-bar">
        <span>
          <b>Max 自动流程</b>
          <small role="status">
            {flow?.label ||
              (project.autoRunPaused
                ? "已暂停，点击继续开始"
                : "添加资料后自动开始")}
          </small>
        </span>
        <button
          className="button secondary"
          disabled={!running && flow?.jobs.some((j) => j.status === "reserved")}
          onClick={() =>
            onChange({
              maxWorkflow: {
                ...(flow && flow.inputKey === maxInputKey(project)
                  ? flow
                  : { ...newMaxWorkflow(project), spending: flow?.spending }),
                enabled: !running,
                status: running ? "paused" : "waiting",
                error: undefined,
                label: running ? "当前请求结束后暂停" : "准备继续",
              },
            })
          }
        >
          {running ? <Pause size={13} /> : <Play size={13} />}
          {running ? "暂停" : "继续"}
        </button>
      </div>
      {flow?.error && <p role="alert">{flow.error}</p>}
      {running && flow?.jobs.some((job) => job.status === "reserved") && (
        <div className="max-generation-placeholders">
          {flow.jobs
            .filter((job) => job.status === "reserved")
            .map((job) => (
              <ImageGenerationProgress
                key={job.id}
                progressKey={generationKey("max", project.id, job.id)}
                label={
                  flow.items?.find((item) => item.id === job.itemId)?.title ||
                  "生成图片"
                }
                fallback="preparing"
              />
            ))}
        </div>
      )}
      {!running && flow?.jobs.some((job) => job.status === "reserved") && (
        <button
          className="button secondary"
          title="仅在已核对服务商没有生成结果时使用；之前的调用仍计入次数"
          onClick={() =>
            onChange({
              maxWorkflow: {
                ...flow,
                enabled: true,
                status: "waiting",
                error: undefined,
                jobs: flow.jobs.map((job) =>
                  job.status === "reserved"
                    ? {
                        ...job,
                        status: "failed",
                        error: "用户已核对无返回结果，允许重新提交",
                      }
                    : job,
                ),
              },
            })
          }
        >
          已核对未生成，继续
        </button>
      )}
      {saveError && <p role="alert">{saveError}</p>}
      {!compact && (
        <>
          <p className="max-flow-note">
            依据当前素材与项目设置连续执行。使用已配置的
            API；暂停后保留已发出请求的返回结果。
          </p>
          {flow?.evidence && (
            <details>
              <summary>资料依据</summary>
              <pre>{flow.evidence}</pre>
            </details>
          )}
          {flow?.research && (
            <details>
              <summary>研究判断</summary>
              <pre>{flow.research}</pre>
            </details>
          )}
          {flow?.directions && (
            <div className="max-directions">
              {flow.directions.map((direction) => (
                <article key={direction.id}>
                  <b>
                    {direction.id} · {direction.name}
                  </b>
                  <p>{direction.description}</p>
                  <small>{direction.reason}</small>
                  <details>
                    <summary>视觉规则</summary>
                    <pre>{direction.rules}</pre>
                  </details>
                </article>
              ))}
            </div>
          )}
          {flow?.selectionReason && (
            <p>
              已选 {flow.selectedDirection}：{flow.selectionReason}
            </p>
          )}
          {flow?.jobs.map((job) => {
            const asset = project.assets.find((a) => a.id === job.assetId);
            return (
              <article className="max-job" key={job.id}>
                {asset && <img src={asset.url} alt={asset.name} />}
                <div>
                  <b>
                    {flow.items?.find((item) => item.id === job.itemId)?.title}{" "}
                    · {job.directionId} ·{" "}
                    {job.role === "sample" ? "代表图" : "成品"}
                  </b>
                  <p>
                    {
                      {
                        queued: "待执行",
                        reserved: "已提交 · 等待结果",
                        generated: "已生成 · 待审核",
                        reviewed: job.review?.passed ? "审核通过" : "待修复",
                        failed: "请求失败",
                      }[job.status]
                    }{" "}
                    · 已调用 {job.attempts} 次
                    {asset && ` · ${asset.width}×${asset.height} px`}
                  </p>
                  {job.error && <small>{job.error}</small>}
                  {asset && (
                    <button
                      className="button secondary"
                      onClick={() =>
                        void saveOriginalImage(asset.url, asset.name).catch(
                          (error) => setSaveError(String(error)),
                        )
                      }
                    >
                      <Download size={12} />
                      保存原图
                    </button>
                  )}
                  {job.prompt && (
                    <details>
                      <summary>完整提示词</summary>
                      <pre>{job.prompt}</pre>
                    </details>
                  )}
                  {job.review && (
                    <details>
                      <summary>
                        审核依据 ·{" "}
                        {job.review.scores.reduce((a, b) => a + b, 0)} 分
                      </summary>
                      <pre>
                        {job.review.observations}
                        {"\n"}
                        {job.review.hardFailures.join("\n")}
                      </pre>
                      <small>
                        {job.review.modelId} · {job.review.time}
                      </small>
                    </details>
                  )}
                </div>
              </article>
            );
          })}
          {flow?.setReview && (
            <details>
              <summary>套图审核</summary>
              <pre>{flow.setReview}</pre>
            </details>
          )}
          {!running && flow && (
            <button
              className="button secondary"
              disabled={flow.jobs.some((j) => j.status === "reserved")}
              onClick={() =>
                onChange({
                  maxWorkflow: {
                    ...newMaxWorkflow(project),
                    spending: flow.spending,
                  },
                })
              }
            >
              <RotateCcw size={13} />
              依据最新资料重新规划
            </button>
          )}
        </>
      )}
    </section>
  );
}
