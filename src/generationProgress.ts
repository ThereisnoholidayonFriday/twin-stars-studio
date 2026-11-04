export type GenerationProgress = {
  stage:
    | "queued"
    | "preparing"
    | "generating"
    | "receiving"
    | "completed"
    | "failed"
    | "stopped";
  percent?: number;
  taskId?: string;
};
const values = new Map<string, GenerationProgress>();
const listeners = new Map<string, Set<() => void>>();
export const generationKey = (...parts: string[]) => parts.join(":");
export const getGenerationProgress = (key: string) => values.get(key);
export function subscribeGenerationProgress(key: string, listener: () => void) {
  const group = listeners.get(key) || new Set();
  group.add(listener);
  listeners.set(key, group);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(key);
  };
}
export function setGenerationProgress(key: string, value?: GenerationProgress) {
  const previous = values.get(key);
  if (
    previous?.stage === value?.stage &&
    previous?.percent === value?.percent &&
    previous?.taskId === value?.taskId
  )
    return;
  if (value) values.set(key, value);
  else values.delete(key);
  listeners.get(key)?.forEach((listener) => listener());
}
export function parseGenerationProgress(
  value: unknown,
): GenerationProgress | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Record<string, unknown>;
  if (
    ![
      "queued",
      "preparing",
      "generating",
      "receiving",
      "completed",
      "failed",
      "stopped",
    ].includes(String(data.stage))
  )
    return;
  return {
    stage: data.stage as GenerationProgress["stage"],
    ...(typeof data.percent === "number" &&
    Number.isFinite(data.percent) &&
    data.percent >= 0 &&
    data.percent <= 100
      ? { percent: data.percent }
      : {}),
    ...(typeof data.taskId === "string" ? { taskId: data.taskId } : {}),
  };
}
