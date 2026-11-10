import { useEffect, useRef, useState } from "react";
import { studioCall } from "../studioServices";
export default function RunJournal({ runId }: { runId: string }) {
  const [events, setEvents] = useState<any[]>([]),
    [more, setMore] = useState(false),
    [error, setError] = useState(""),
    [records, setRecords] = useState<Record<string, any>>({});
  const next = useRef<() => void>(() => {});
  useEffect(() => {
    let stopped = false,
      pending = false,
      cursor = 0,
      hasMore = false;
    setEvents([]);
    setRecords({});
    setError("");
    setMore(false);
    const load = async (manual = false) => {
      if (stopped || pending || (hasMore && !manual)) return;
      pending = true;
      try {
        const value = await studioCall("runs.events", {
          id: runId,
          after: cursor,
          limit: 100,
        });
        if (!stopped) {
          cursor = value.cursor;
          hasMore = value.hasMore;
          setEvents((old) => [
            ...new Map(
              [...old, ...value.events].map((e) => [e.sequence, e]),
            ).values(),
          ]);
          setMore(value.hasMore);
        }
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      } finally {
        pending = false;
      }
    };
    next.current = () => void load(true);
    void load();
    const stop = window.studioDesktop?.services?.onEvent((e) => {
      if (e.id === runId) void load();
    });
    const timer = setInterval(() => void load(), 5000);
    return () => {
      stopped = true;
      stop?.();
      clearInterval(timer);
    };
  }, [runId]);
  return (
    <details className="project-run-journal">
      <summary>
        全部读取、执行与结论记录 · {events.length}
        {more ? "（还有记录）" : ""}
      </summary>
      {error && <p role="alert">{error}</p>}
      {events.map((e) => (
        <article key={e.sequence}>
          <small>{new Date(e.time).toLocaleString("zh-CN")}</small>
          <p>
            {e.summary || e.error || `状态：${e.status || e.stage || e.type}`}
          </p>
          {e.resultRef && (
            <details
              onToggle={(event) => {
                if (event.currentTarget.open && !records[e.resultRef])
                  void studioCall("runs.record", {
                    id: runId,
                    reference: e.resultRef,
                  })
                    .then((value) =>
                      setRecords((old) => ({ ...old, [e.resultRef]: value })),
                    )
                    .catch((cause) => setError(cause.message));
              }}
            >
              <summary>查看这次保存的结论与来源</summary>
              <pre>
                {typeof records[e.resultRef] === "string"
                  ? records[e.resultRef]
                  : JSON.stringify(records[e.resultRef], null, 2)}
              </pre>
            </details>
          )}
        </article>
      ))}
      {more && (
        <button onClick={() => next.current()}>继续加载 100 条记录</button>
      )}
    </details>
  );
}
