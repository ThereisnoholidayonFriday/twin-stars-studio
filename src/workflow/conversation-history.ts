import type { Job, Message, Project } from "./types";
export type HistoryEntry = {
  id: string;
  at: string;
  message?: Message;
  jobs?: Job[];
};
export function conversationHistory(project: Project): HistoryEntry[] {
  const session = project.sessions.find(
    (s) => s.id === project.activeSessionId,
  );
  if (!session) return [];
  const messages = [...session.messages].sort((a, b) =>
    a.at.localeCompare(b.at),
  );
  const allMessages = project.sessions
    .flatMap((s) => s.messages.map((m) => ({ ...m, sessionId: s.id })))
    .sort((a, b) => a.at.localeCompare(b.at));
  const groups = new Map<string, HistoryEntry>();
  for (const job of project.run.jobs) {
    const preceding = [...allMessages]
      .reverse()
      .find((m) => m.at <= job.createdAt);
    const sessionId =
      job.sessionId || preceding?.sessionId || project.sessions[0]?.id;
    if (sessionId !== session.id) continue;
    const id = "results-" + (job.executionId || preceding?.id || job.id);
    const group = groups.get(id) || { id, at: job.createdAt, jobs: [] };
    group.jobs!.push(job);
    groups.set(id, group);
  }
  return [
    ...messages.map((m) => ({ id: m.id, at: m.at, message: m })),
    ...groups.values(),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
