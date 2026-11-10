import { useEffect, useState } from "react";
import type { Project } from "../types";
import { studioCall } from "../studioServices";
const labels: Record<string, string> = {
  "automatic-activation": "已自动记住明确要求",
  snapshot: "任务已固定适用规则",
  revoked: "已撤回规则",
  rejected: "未采用规则",
  approved: "已确认规则",
  proposed: "待整理的反馈",
  configuration: "学习设置变更",
};
export default function MemoryJournal({ project }: { project: Project }) {
  const [rows, setRows] = useState<any[]>([]),
    [error, setError] = useState(""),
    [more, setMore] = useState(false);
  useEffect(() => {
    if (!window.studioDesktop?.services || project.workflowDemo) return;
    let alive = true;
    setRows([]);
    const refresh = async () => {
      try {
        const value = await studioCall<any[]>("learning.history", {
          project,
          limit: 30,
        });
        if (alive) {
          setRows((old) =>
            [
              ...new Map(
                [...old, ...value].map((row) => [row.seq, row]),
              ).values(),
            ].sort((a, b) => b.seq - a.seq),
          );
          setMore(value.length === 30);
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [project.id]);
  if (!rows.length && !error) return null;
  return (
    <details className="project-memory-journal">
      <summary>
        记忆、规则应用与来源记录{rows.length ? ` · ${rows.length}` : ""}
      </summary>
      <p>当前明确要求优先；通用偏好用于后续项目，产品事实限定当前项目。</p>
      {error && <p role="alert">{error}</p>}
      {rows.map((row) => (
        <details key={row.seq}>
          <summary>
            {labels[row.kind] || "规则检查记录"} ·{" "}
            {new Date(row.created_at).toLocaleString("zh-CN")}
          </summary>
          <pre>{JSON.stringify(row.body, null, 2)}</pre>
        </details>
      ))}
      {more && (
        <button
          onClick={() =>
            void studioCall<any[]>("learning.history", {
              project,
              before: rows.at(-1)?.seq,
              limit: 30,
            })
              .then((value) => {
                setRows((old) =>
                  [
                    ...new Map(
                      [...old, ...value].map((row) => [row.seq, row]),
                    ).values(),
                  ].sort((a, b) => b.seq - a.seq),
                );
                setMore(value.length === 30);
              })
              .catch((e) => setError(e.message))
          }
        >
          更早的记忆记录
        </button>
      )}
    </details>
  );
}
