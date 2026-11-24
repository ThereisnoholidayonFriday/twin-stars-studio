import { ReadableText } from "./interaction";
import { useMemo, useState } from "react";
import { Check, Image as ImageIcon, Pin, PinOff, X } from "lucide-react";
import { conversationHistory, type HistoryEntry } from "./conversation-history";
import type { Job, Project } from "./types";
import type { Dispatch } from "./Workspace";
import { Thumb } from "./Workspace";

function ResultStrip({
  entry,
  project,
  pinned,
  onPin,
  openJob,
  onRevise,
  act,
  busy,
}: {
  entry: HistoryEntry;
  project: Project;
  pinned: boolean;
  onPin: () => void;
  openJob: (job: Job) => void;
  onRevise: (job: Job) => void;
  act: Dispatch;
  busy: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const validSelection = selected.filter((id) =>
    entry.jobs?.some((j) => j.id === id),
  );
  const run = (decision: string) =>
    void act("image.decide", { jobIds: validSelection, decision }).catch(
      () => {},
    );
  return (
    <section
      className={"history-results " + (pinned ? "is-pinned" : "")}
      aria-label={pinned ? "置顶制作结果" : "历史制作结果"}
    >
      <header>
        <strong>
          制作结果 <small>{entry.jobs?.length} 张</small>
        </strong>
        <time>
          {new Date(entry.at).toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        <button
          type="button"
          aria-label={pinned ? "取消置顶结果" : "置顶这次结果"}
          title={pinned ? "取消置顶" : "置顶到对话上方"}
          onClick={onPin}
        >
          {pinned ? <PinOff size={15} /> : <Pin size={15} />}
        </button>
      </header>
      <div
        className="history-result-strip"
        tabIndex={0}
        aria-label="横向图片结果"
      >
        {entry.jobs?.map((job) => {
          const title = job.snapshot.slot.title;
          const stale = job.signature !== project.signatures[job.slotId];
          const status =
            project.adopted[job.slotId] === job.id
              ? "已采用"
              : job.status === "completed"
                ? job.review?.status === "pass"
                  ? "未发现问题"
                  : "查看复核"
                : (
                    {
                      failed: "生成失败",
                      unknown: "结果待核对",
                      recoverable: "等待恢复",
                      submitting: "正在生成",
                      checking: "正在检查",
                    } as Record<string, string>
                  )[job.status] || job.status;
          return (
            <article className="history-image" key={job.id}>
              <button
                className="history-image-preview"
                aria-label={`查看 ${title} 的图片与检查`}
                onClick={() => openJob(job)}
              >
                {job.fileId ? (
                  <Thumb projectId={project.id} fileId={job.fileId} />
                ) : (
                  <ImageIcon size={24} />
                )}
              </button>
              <label title={title}>
                <input
                  type="checkbox"
                  aria-label={`选择 ${title}`}
                  checked={selected.includes(job.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, job.id]
                        : selected.filter((id) => id !== job.id),
                    )
                  }
                />
                <span>{title}</span>
              </label>
              <small
                className={job.error ? "error" : ""}
                title={job.error || status}
              >
                {stale ? "旧版本 · " : ""}
                {status}
              </small>
            </article>
          );
        })}
      </div>
      {!!validSelection.length && (
        <footer>
          <span>{validSelection.length} 项已选</span>
          <button
            disabled={
              busy ||
              validSelection.some((id) => {
                const j = entry.jobs!.find((j) => j.id === id)!;
                return (
                  !j.basic?.ok ||
                  j.status !== "completed" ||
                  j.signature !== project.signatures[j.slotId]
                );
              })
            }
            onClick={() => run("adopt")}
          >
            <Check size={13} />
            采用
          </button>
          <button disabled={busy} onClick={() => run("reject")}>
            退回
          </button>
          <button
            disabled={busy || validSelection.length !== 1}
            onClick={() =>
              onRevise(entry.jobs!.find((j) => j.id === validSelection[0])!)
            }
          >
            返修
          </button>
          <button aria-label="取消选择" onClick={() => setSelected([])}>
            <X size={13} />
          </button>
        </footer>
      )}
    </section>
  );
}
export function ConversationHistory(props: {
  project: Project;
  act: Dispatch;
  busy: boolean;
  openJob: (job: Job) => void;
  onRevise: (job: Job) => void;
}) {
  const { project } = props;
  const key = `twin-results-pin:${project.id}:${project.activeSessionId}`;
  const [pinnedId, setPinnedId] = useState(() => {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  });
  const entries = useMemo(() => conversationHistory(project), [project]);
  const pin = (id: string) => {
    const next = pinnedId === id ? "" : id;
    setPinnedId(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  };
  const pinned = entries.find((e) => e.id === pinnedId && e.jobs);
  return (
    <div className="conversation-history">
      {pinned && (
        <div className="pinned-result-float">
          <ResultStrip
            {...props}
            entry={pinned}
            pinned
            onPin={() => pin(pinned.id)}
          />
        </div>
      )}
      {entries.map((entry) =>
        entry.message ? (
          <article key={entry.id} className={"message " + entry.message.role}>
            {entry.message.role !== "user" && (
              <div className="message-label">
                Twin Stars
                <time>
                  {new Date(entry.at).toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
            )}
            {entry.message.role === "user" ? <div>{entry.message.text}</div> : <ReadableText text={entry.message.text} />}
          </article>
        ) : pinnedId === entry.id ? (
          <div className="pinned-history-marker" key={entry.id}>
            <Pin size={13} />
            本次 {entry.jobs?.length} 张结果已置顶
            <button onClick={() => pin(entry.id)}>放回这里</button>
          </div>
        ) : (
          <ResultStrip
            {...props}
            key={entry.id}
            entry={entry}
            pinned={false}
            onPin={() => pin(entry.id)}
          />
        ),
      )}
    </div>
  );
}
