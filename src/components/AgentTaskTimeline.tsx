import { useCallback, useEffect, useRef, useState } from "react";
import type { Project } from "../types";
import { studioCall } from "../studioServices";
import RunUsage from "./RunUsage";
const labels: Record<string, string> = {
  queued: "排队",
  running: "执行中",
  complete: "已完成",
  failed: "未完成",
  uncertain: "结果待核对",
  waiting: "需要补充",
  paused: "已暂停",
  linked: "已接入项目流程",
  cancelled: "已取消",
  requesting: "已发送请求",
  continuing: "继续读取",
  retrying: "恢复读取",
};
const kinds: Record<string, string> = {
  model: "模型任务",
  chat: "资料阅读与对话",
  max: "套图任务",
  learning: "学习整理",
  "project-control": "项目修订",
};
function Result({ value }: { value: any }) {
  if (value == null) return null;
  return (
    <>
      <p style={{ whiteSpace: "pre-wrap" }}>
        {value.text || value.error || ""}
      </p>
      {value.images?.map((src: string, i: number) => (
        <img
          key={i}
          src={src}
          alt={`任务实际返回图片 ${i + 1}`}
          style={{ maxWidth: 240, maxHeight: 240 }}
        />
      ))}
      {value.storageWarnings?.map((warning: string) => (
        <p key={warning} role="alert">
          {warning}
        </p>
      ))}
      {value.observations?.length > 0 && (
        <details>
          <summary>逐项读取记录与来源 · {value.observations.length}</summary>
          {value.observations.map((note: any, i: number) => (
            <article key={i}>
              <strong>{note.source || note.locator}</strong>
              <p style={{ whiteSpace: "pre-wrap" }}>
                {typeof note.note === "string"
                  ? note.note
                  : JSON.stringify(note.note ?? note.observation)}
              </p>
              {note.observer && (
                <small>
                  观察来源：{note.observer.model} · {note.observer.role}
                </small>
              )}
            </article>
          ))}
        </details>
      )}
      {value.coverage?.length > 0 && (
        <details>
          <summary>资料覆盖与未完成项</summary>
          <pre>{JSON.stringify(value.coverage, null, 2)}</pre>
        </details>
      )}
    </>
  );
}
export default function AgentTaskTimeline({
  project,
  channel,
}: {
  project: Project;
  channel?: "canvas";
}) {
  const [tasks, setTasks] = useState<any[]>([]),
    [more, setMore] = useState(false),
    [error, setError] = useState(""),
    [unreadableCount, setUnreadableCount] = useState(0),
    [details, setDetails] = useState<Record<string, any>>({});
  const opened = useRef(new Set<string>());
  const cursor = useRef(""),
    generation = useRef(0),
    pending = useRef(false);
  const sessionId =
    channel === "canvas"
      ? project.activeCanvasId
      : project.activeConversationId &&
          project.activeConversationId !== `${project.id}-chat`
        ? project.activeConversationId
        : undefined;
  const refresh = useCallback(
    async (older = false) => {
      if (pending.current) return;
      pending.current = true;
      const version = generation.current;
      try {
        const value = await studioCall("tasks.list", {
          projectId: project.id,
          scope: sessionId ? { sessionId } : undefined,
          before: older ? cursor.current : undefined,
          limit: 30,
        });
        if (version !== generation.current) return;
        setTasks((old) =>
          [
            ...new Map([...old, ...value.tasks].map((t) => [t.id, t])).values(),
          ].sort((a, b) =>
            (a.createdAt + a.id).localeCompare(b.createdAt + b.id),
          ),
        );
        if (older || !cursor.current) {
          cursor.current = value.cursor;
          setMore(value.hasMore);
        }
        setUnreadableCount(value.unreadableCount || 0);
        setError("");
      } catch (e) {
        if (version === generation.current) setError((e as Error).message);
      } finally {
        pending.current = false;
      }
    },
    [project.id, sessionId],
  );
  useEffect(() => {
    generation.current++;
    cursor.current = "";
    pending.current = false;
    opened.current.clear();
    setTasks([]);
    setDetails({});
    setMore(false);
    setUnreadableCount(0);
    setError("");
    if (window.studioDesktop?.services) void refresh();
    const stop = window.studioDesktop?.services?.onEvent((e) => {
      if ((e as any).projectId === project.id && e.service === "tasks")
        void refresh();
    });
    const timer = setInterval(() => {
      if (window.studioDesktop?.services) void refresh();
    }, 5000);
    return () => {
      generation.current++;
      stop?.();
      clearInterval(timer);
    };
  }, [refresh, project.id]);
  async function load(id: string, after = 0) {
    const version = generation.current;
    try {
      const [value, events] = await Promise.all([
        studioCall("tasks.detail", { id, projectId: project.id }),
        studioCall("tasks.events", {
          id,
          projectId: project.id,
          after,
          limit: 100,
        }),
      ]);
      if (version === generation.current)
        setDetails((old) => ({
          ...old,
          [id]: {
            ...value,
            ...events,
            events: after
              ? [
                  ...new Map(
                    [...(old[id]?.events || []), ...events.events].map((e) => [
                      e.sequence,
                      e,
                    ]),
                  ).values(),
                ]
              : events.events,
          },
        }));
    } catch (e) {
      if (version === generation.current) setError((e as Error).message);
    }
  }
  async function control(id: string, action: string) {
    try {
      await studioCall("tasks.control", { id, projectId: project.id, action });
      await refresh();
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!tasks.length && !error && !unreadableCount) return null;
  return (
    <section className="project-task-timeline" aria-label="项目任务记录">
      {error && <p role="alert">{error}</p>}
      {unreadableCount > 0 && <p role="alert">工作空间有 {unreadableCount} 个任务记录暂时无法读取，原文件未更改；其他任务仍可查看。请保留资料并检查运行环境自检中的恢复报告，不要重复提交原请求。</p>}
      {more && <button onClick={() => void refresh(true)}>更早的任务</button>}
      {tasks.map((t) => (
        <article key={t.id}>
          <strong>
            {kinds[t.kind] || t.kind} · {labels[t.status] || t.status}
          </strong>
          <small> · {new Date(t.createdAt).toLocaleString("zh-CN")}</small>
          {t.summary && <p style={{ whiteSpace: "pre-wrap" }}>{t.summary}</p>}
          <details
            onToggle={(e) => {
              if (e.currentTarget.open) { opened.current.add(t.id); void load(t.id); } else opened.current.delete(t.id);
            }}
          >
            <summary>读取、调用与实际结果</summary>
            {details[t.id]?.events?.map((e: any) => (
              <p key={e.sequence}>
                {labels[e.summary] ||
                  e.summary ||
                  e.error ||
                  labels[e.status] ||
                  e.type}
              </p>
            ))}
            <Result value={details[t.id]?.result} />
            {details[t.id]?.rules?.snapshot && (
              <details>
                <summary>本次采用的规则与来源</summary>
                <pre>
                  {JSON.stringify(details[t.id].rules.snapshot, null, 2)}
                </pre>
              </details>
            )}
            {details[t.id]?.hasMore && (
              <button onClick={() => void load(t.id, details[t.id].cursor)}>
                更多执行明细
              </button>
            )}
            <RunUsage runId={t.id} />
            {t.error && <p role="alert">{t.error}</p>}
            {["running", "queued"].includes(t.status) && (
              <button onClick={() => void control(t.id, "pause")}>
                暂停新增调用
              </button>
            )}
            {t.status === "uncertain" && (
              <button onClick={() => void control(t.id, "query")}>
                核对原请求结果
              </button>
            )}
          </details>
        </article>
      ))}
    </section>
  );
}

