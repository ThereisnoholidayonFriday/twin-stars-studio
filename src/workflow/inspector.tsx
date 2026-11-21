import { useEffect, useState } from "react";
import { api, download } from "./api";
import type { Project, ProjectFile, FileResult, Plan, Slot } from "./types";
import type { Dispatch } from "./Workspace";
import { Thumb } from "./Workspace";
function TextDiff({ before, after }: { before: string; after: string }) {
  const a = before.split("\n"),
    b = after.split("\n");
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  if (start === a.length && start === b.length)
    return <p className="muted">内容没有差异。</p>;
  return (
    <pre className="text-diff">
      {a.slice(Math.max(0, start - 3), start).map((line, i) => (
        <span key={"s" + i}>
          {" "}
          {line}
          {"\n"}
        </span>
      ))}
      {a.slice(start, a.length - end).map((line, i) => (
        <span className="removed" key={"r" + i}>
          − {line}
          {"\n"}
        </span>
      ))}
      {b.slice(start, b.length - end).map((line, i) => (
        <span className="added" key={"a" + i}>
          + {line}
          {"\n"}
        </span>
      ))}
      {b.slice(b.length - end, b.length - end + 3).map((line, i) => (
        <span key={"e" + i}>
          {" "}
          {line}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}
type Props = {
  tab: string;
  project: Project;
  file?: FileResult;
  setFile: (f: FileResult) => void;
  jobId: string;
  setJobId: (id: string) => void;
  slotId: string;
  setSlotId: (id: string) => void;
  openFile: (f: ProjectFile) => Promise<void>;
  act: Dispatch;
  busy: boolean;
};
export function Inspector({
  tab,
  project: p,
  file,
  setFile,
  jobId,
  setJobId,
  slotId,
  setSlotId,
  openFile,
  act,
  busy,
}: Props) {
  const [draft, setDraft] = useState("");
  const [version, setVersion] = useState("");
  const [compare, setCompare] = useState("");
  const [diff, setDiff] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(p.plan);
  const planFile = p.files.find(
    (f) => f.name === "图需.json" && f.kind === "working",
  );
  const currentPlanVersion = planFile?.versions.at(-1)?.id || "";
  const [planBaseVersion, setPlanBaseVersion] = useState(currentPlanVersion);
  const [planDirty, setPlanDirty] = useState(false);
  const [name, setName] = useState("");
  const [localError, setLocalError] = useState("");
  const [resolution, setResolution] = useState("");
  useEffect(() => {
    setDraft(file?.content || "");
    setVersion(file?.file.versions.at(-1)?.id || "");
    setCompare("");
    setDiff(false);
  }, [file]);
  const loadPlan = () => {
    setPlan(p.plan);
    setPlanBaseVersion(currentPlanVersion);
    setPlanDirty(false);
  };
  useEffect(() => {
    if (!planDirty) loadPlan();
  }, [currentPlanVersion, planDirty]);
  const editPlan = (next: Plan) => {
    setPlan(next);
    setPlanDirty(true);
  };
  const run = (
    action: Parameters<Dispatch>[0],
    input?: Record<string, unknown>,
  ) => void act(action, input).catch(() => {});
  const job = p.run.jobs.find((j) => j.id === jobId) || p.run.jobs.at(-1);
  const jobs = p.run.jobs.filter((j) => j.slotId === (job?.slotId || slotId));
  const slot = plan?.slots.find((s) => s.id === slotId) || plan?.slots[0];
  const change = (key: keyof Slot, value: unknown) => {
    if (plan && slot)
      editPlan({
        ...plan,
        slots: plan.slots.map((s) =>
          s.id === slot.id ? { ...s, [key]: value } : s,
        ),
      });
  };
  const savePlan = async () => {
    if (planFile && plan) {
      try {
        await act("file.edit", {
          fileId: planFile.id,
          expectedVersion: planBaseVersion,
          content: JSON.stringify(plan, null, 2),
        });
        setPlanDirty(false);
      } catch {}
    }
  };
  return (
    <div className="inspector-body">
      {localError && <p className="error">{localError}</p>}
      {tab === "方案" ? (
        p.plan ? (
          <>
            <h2>完整制作方案</h2>
            <p>{p.plan.style}</p>
            <div className="note">
              <strong>
                代表样图：
                {p.plan.slots.find((s) => s.id === p.plan?.sampleSlotId)?.title}
              </strong>
              <p>{p.plan.sampleReason}</p>
            </div>
            <p className="muted">
              方案确认绑定全部图需、参考版本和模型配置。编辑图需后需重新确认。
            </p>
            {p.plan.slots.map((s, i) => (
              <details className="plan-slot" key={s.id} open={i === 0}>
                <summary>
                  {String(i + 1).padStart(2, "0")}　{s.title}
                  <small>
                    {s.width} × {s.height}
                  </small>
                </summary>
                <dl>
                  {(
                    [
                      ["purpose", "图片目的"],
                      ["sellingPoint", "卖点依据"],
                      ["scene", "场景"],
                      ["subject", "主体"],
                      ["camera", "镜头"],
                      ["composition", "构图"],
                      ["lighting", "光线"],
                      ["style", "风格"],
                      ["copy", "准确文案"],
                      ["color", "颜色"],
                      ["language", "语言"],
                      ["protection", "产品保护"],
                      ["prompt", "完整提示词"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>{s[key] || "无图内文字"}</dd>
                    </div>
                  ))}
                </dl>
                <h4>参考与来源</h4>
                {[...new Set([...s.referenceIds, ...s.sourceIds])].map((id) => {
                  const f = p.files.find((f) => f.id === id);
                  return (
                    f && (
                      <button
                        key={id}
                        className="file-link"
                        onClick={() => void openFile(f)}
                      >
                        {f.label || f.name}
                      </button>
                    )
                  );
                })}
                <h4>检查要点</h4>
                <ul>
                  {s.checks.map((v, j) => (
                    <li key={j}>{v}</li>
                  ))}
                </ul>
              </details>
            ))}
            <h3>本次模型</h3>
            {Object.entries(p.run.modelIds).map(([role, id]) => (
              <p className="muted" key={role}>
                {role}：{id}
              </p>
            ))}
          </>
        ) : (
          <p className="empty-text">资料分析完成后，这里显示整套方案。</p>
        )
      ) : null}
      {tab === "图需" ? (
        plan && slot ? (
          <>
            <h2>图需表格</h2>
            <p className="muted">
              所有图位规格和文案以此为准。保存后会显示受影响图位。
            </p>
            {planDirty && currentPlanVersion !== planBaseVersion && (
              <div className="note" role="status">
                <p>
                  图需已有新版本。当前编辑内容已保留，请复制所需修改后载入最新版；旧版本无法覆盖新内容。
                </p>
                <button onClick={loadPlan}>放弃当前编辑并载入最新版</button>
              </div>
            )}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>图位</th>
                    <th>尺寸</th>
                    <th>颜色</th>
                    <th>语言</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.slots.map((s) => (
                    <tr
                      key={s.id}
                      className={slot.id === s.id ? "selected" : ""}
                      onClick={() => setSlotId(s.id)}
                    >
                      <td>
                        <button>{s.title}</button>
                      </td>
                      <td>
                        {s.width} × {s.height}
                      </td>
                      <td>{s.color}</td>
                      <td>{s.language}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label>
              共同风格
              <textarea
                value={plan.style}
                onChange={(e) => editPlan({ ...plan, style: e.target.value })}
              />
            </label>
            <label>
              代表样图
              <select
                value={plan.sampleSlotId}
                onChange={(e) =>
                  editPlan({ ...plan, sampleSlotId: e.target.value })
                }
              >
                {plan.slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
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
            <hr />
            <h3>{slot.title}</h3>
            {(
              [
                ["title", "标题"],
                ["purpose", "图片目的"],
                ["sellingPoint", "卖点依据"],
                ["scene", "场景"],
                ["subject", "主体位置"],
                ["camera", "镜头"],
                ["composition", "构图"],
                ["lighting", "光线"],
                ["style", "风格"],
                ["copy", "准确文案"],
                ["color", "颜色"],
                ["language", "语言"],
                ["protection", "保护项"],
                ["prompt", "完整提示词"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <textarea
                  value={slot[key]}
                  rows={key === "prompt" ? 7 : 2}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
            <div className="two-fields">
              <label>
                宽
                <input
                  type="number"
                  value={slot.width}
                  onChange={(e) => change("width", Number(e.target.value))}
                />
              </label>
              <label>
                高
                <input
                  type="number"
                  value={slot.height}
                  onChange={(e) => change("height", Number(e.target.value))}
                />
              </label>
            </div>
            <label>
              检查要点，每行一条
              <textarea
                value={slot.checks.join("\n")}
                onChange={(e) =>
                  change("checks", e.target.value.split("\n").filter(Boolean))
                }
              />
            </label>
            {(["referenceIds", "sourceIds"] as const).map((key) => (
              <label key={key}>
                {key === "referenceIds"
                  ? "图片参考（多选）"
                  : "资料来源（多选）"}
                <select
                  multiple
                  value={slot[key]}
                  onChange={(e) =>
                    change(
                      key,
                      Array.from(e.target.selectedOptions).map((o) => o.value),
                    )
                  }
                >
                  {p.files
                    .filter(
                      (f) =>
                        f.kind !== "output" &&
                        (key === "sourceIds" || f.mime.startsWith("image/")),
                    )
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label || f.name}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <button
              className="primary sticky-save"
              disabled={busy || !planDirty}
              onClick={savePlan}
            >
              保存图需新版本
            </button>
          </>
        ) : (
          <p className="empty-text">完成分析后可以逐图编辑。</p>
        )
      ) : null}
      {tab === "图片" ? (
        job ? (
          <>
            <h2>图片版本与检查</h2>
            <label>
              图位
              <select
                value={job.slotId}
                onChange={(e) => {
                  setSlotId(e.target.value);
                  setJobId(
                    p.run.jobs.filter((j) => j.slotId === e.target.value).at(-1)
                      ?.id || "",
                  );
                }}
              >
                {p.plan?.slots
                  .filter((s) => p.run.jobs.some((j) => j.slotId === s.id))
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              候选版本
              <select value={job.id} onChange={(e) => setJobId(e.target.value)}>
                {jobs.map((j, i) => (
                  <option value={j.id} key={j.id}>
                    v{i + 1} · {new Date(j.createdAt).toLocaleString()}{" "}
                    {p.adopted[j.slotId] === j.id ? "· 已采用" : ""}
                  </option>
                ))}
              </select>
            </label>
            {job.fileId && (
              <div className="large-preview">
                <Thumb projectId={p.id} fileId={job.fileId} />
              </div>
            )}
            <p className="muted">切换预览不会改变已确认或已采用版本。</p>
            {job.error && <p className="error">{job.error}</p>}
            {job.status === "unknown" && (
              <details>
                <summary>服务商无法查询时，人工核对</summary>
                <p className="muted">
                  先在服务商后台核对原请求。仅当明确失败后，填写依据并解除重试限制。
                </p>
                <textarea
                  aria-label="原请求核对依据"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                />
                <button
                  disabled={busy || !resolution.trim()}
                  onClick={() =>
                    run("task.resolve", {
                      jobId: job.id,
                      note: resolution,
                      confirmedFailed: true,
                    })
                  }
                >
                  已在服务商确认失败
                </button>
              </details>
            )}
            {job.signature !== p.signatures[job.slotId] && (
              <div className="note">输入依据已改变，此版本保留为历史。</div>
            )}
            <h3>程序检查</h3>
            <p>
              {job.basic
                ? `${job.basic.width} × ${job.basic.height} · ${job.basic.ok ? "符合尺寸要求" : "不符合尺寸要求"}`
                : "尚未完成"}
            </p>
            <h3>视觉复核</h3>
            <p>{job.review?.summary || "尚未完成"}</p>
            <ul>
              {job.review?.issues.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
            <p className="muted">复核意见供审阅参考，采用由你决定。</p>
            <div className="actions">
              <button
                disabled={
                  busy ||
                  job.status !== "completed" ||
                  !job.basic?.ok ||
                  job.signature !== p.signatures[job.slotId]
                }
                onClick={() =>
                  run("image.decide", { jobIds: [job.id], decision: "adopt" })
                }
              >
                采用此版本
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run("image.decide", { jobIds: [job.id], decision: "reject" })
                }
              >
                退回
              </button>
              {job.fileId && (
                <button
                  disabled={busy}
                  onClick={() => run("task.check", { jobId: job.id })}
                >
                  重新复核
                </button>
              )}
              {["unknown", "recoverable"].includes(job.status) && (
                <button
                  disabled={busy}
                  onClick={() => run("task.reconcile", { jobId: job.id })}
                >
                  查询原请求
                </button>
              )}
              {job.status === "failed" && (
                <button
                  disabled={busy}
                  onClick={() => run("task.retry", { slotId: job.slotId })}
                >
                  重试此图位
                </button>
              )}
            </div>
            {job.slotId === p.plan?.sampleSlotId &&
              job.status === "completed" && (
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !job.basic?.ok ||
                    job.signature !== p.signatures[job.slotId]
                  }
                  onClick={() =>
                    run("task.confirmSample", {
                      jobId: job.id,
                      signature: p.planSignature,
                    })
                  }
                >
                  确认此样图版本并继续
                </button>
              )}
            <details>
              <summary>输入版本记录</summary>
              <pre>{JSON.stringify(job.snapshot, null, 2)}</pre>
            </details>
          </>
        ) : (
          <p className="empty-text">确认方案后，实际生成的样图会显示在这里。</p>
        )
      ) : null}
      {tab === "文件" ? (
        <>
          <h2>项目文件</h2>
          <div className="file-tree">
            {(["working", "original", "extracted", "output"] as const).map(
              (kind) => (
                <details key={kind} open={kind === "working"}>
                  <summary>
                    {
                      {
                        working: "工作文档",
                        original: "原始资料",
                        extracted: "可读资料",
                        output: "制作结果",
                      }[kind]
                    }
                  </summary>
                  {p.files
                    .filter((f) => f.kind === kind)
                    .map((f) => (
                      <button
                        className={file?.file.id === f.id ? "active" : ""}
                        key={f.id}
                        onClick={() => void openFile(f)}
                      >
                        <span>{f.label || f.name}</span>
                        <small>v{f.versions.length}</small>
                      </button>
                    ))}
                </details>
              ),
            )}
          </div>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (name) {
                run("file.create", { name, content: "" });
                setName("");
              }
            }}
          >
            <input
              placeholder="新文档名称.md"
              aria-label="新文档名称"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button disabled={busy || !name}>创建</button>
          </form>
          {file && (
            <section className="file-editor">
              <h3>{file.file.label || file.file.name}</h3>
              <div className="actions">
                <select
                  aria-label="文件版本"
                  value={version}
                  onChange={async (e) => {
                    const v = e.target.value;
                    setVersion(v);
                    try {
                      const r = await api.call<FileResult>("file.read", {
                        projectId: p.id,
                        fileId: file.file.id,
                        version: v,
                      });
                      setCompare(r.content || "");
                      setDraft(r.content || "");
                    } catch (e) {
                      setLocalError((e as Error).message);
                    }
                  }}
                >
                  {file.file.versions.map((v, i) => (
                    <option key={v.id} value={v.id}>
                      v{i + 1} · {v.reason || "保存"}
                    </option>
                  ))}
                </select>
                <button onClick={() => setDiff(!diff)}>差异</button>
                <button
                  onClick={async () => {
                    const r = await api.call<FileResult>("file.read", {
                      projectId: p.id,
                      fileId: file.file.id,
                      version,
                      download: true,
                    });
                    if (r.data)
                      download(
                        r.data,
                        file.file.label ||
                          file.file.name.split("/").at(-1) ||
                          "文件",
                        file.file.mime,
                      );
                  }}
                >
                  下载
                </button>
              </div>
              {file.source ? (
                <img
                  className="file-image"
                  src={file.source}
                  alt={file.file.label || file.file.name}
                />
              ) : (
                <>
                  {diff ? (
                    <div className="diff-view">
                      <h4>
                        当前版本 → {compare ? "选择的历史版本" : "本次编辑"}
                      </h4>
                      <TextDiff before={file.content || ""} after={draft} />
                    </div>
                  ) : (
                    <textarea
                      className="document-editor"
                      aria-label="文件内容"
                      readOnly={
                        file.readonly ||
                        version !== file.file.versions.at(-1)?.id
                      }
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                  )}{" "}
                  {!file.readonly &&
                    (version === file.file.versions.at(-1)?.id ? (
                      <button
                        className="primary"
                        disabled={busy || draft === file.content}
                        onClick={async () => {
                          try {
                            await act("file.edit", {
                              fileId: file.file.id,
                              expectedVersion: version,
                              content: draft,
                            });
                            setFile(
                              await api.call<FileResult>("file.read", {
                                projectId: p.id,
                                fileId: file.file.id,
                              }),
                            );
                          } catch {}
                        }}
                      >
                        保存新版本
                      </button>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run("file.restore", {
                            fileId: file.file.id,
                            version,
                            expectedVersion: file.file.versions.at(-1)?.id,
                          })
                        }
                      >
                        恢复所选历史为新版本
                      </button>
                    ))}
                </>
              )}
              {file.file.kind === "original" && (
                <>
                  <label>
                    资料用途
                    <select
                      value={file.file.role}
                      disabled={busy}
                      onChange={(e) =>
                        run("file.role", {
                          fileId: file.file.id,
                          role: e.target.value,
                        })
                      }
                    >
                      {Object.entries({
                        product: "产品",
                        requirements: "图需",
                        reference: "参考",
                        training: "培训",
                        custom: "自定义",
                      }).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                  {p.sources.find((s) => s.fileId === file.file.id)?.status ===
                    "failed" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        run("file.retry", { fileId: file.file.id })
                      }
                    >
                      重新解析原件
                    </button>
                  )}
                </>
              )}
              <details>
                <summary>来源定位</summary>
                <pre>
                  {JSON.stringify(
                    p.sources.find((s) => s.fileId === file.file.id) || {
                      sourceIds: file.file.sourceIds,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
