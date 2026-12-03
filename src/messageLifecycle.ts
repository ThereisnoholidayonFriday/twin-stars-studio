import type { Message } from "./types";

/** Completed history is independent of the project's image queue. */
export function changeMessages(
  messages: Message[],
  id?: string,
  restore = false,
  replying = false,
): Message[] {
  const target = id ? messages.find((m) => m.id === id) : undefined;
  if (id && !target) return messages;
  if ((!id && replying) || (target?.delivery === "pending" && replying))
    throw new Error("这条回复仍在进行，请先停止回复再删除。");
  return messages.map((m) =>
    (!id || m.id === id) && (restore || !m.deletedAt)
      ? { ...m, deletedAt: restore ? undefined : new Date().toISOString() }
      : m,
  );
}
