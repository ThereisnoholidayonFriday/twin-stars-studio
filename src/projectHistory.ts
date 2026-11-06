import type { Project } from "./types";

// A session view replaces messages/nodes. Keep its canonical history available
// in memory only; symbols survive object spreads but are not exported as JSON.
const historySource = Symbol("project-history-source");
type HistoryView = Project & {
  [historySource]?: {
    project: Project;
    channel: "workbench" | "canvas";
    id: string;
  };
};
export function attachProjectHistory(
  view: Project,
  project: Project,
  channel: "workbench" | "canvas",
  id: string,
): Project {
  return { ...view, [historySource]: { project, channel, id } } as HistoryView;
}
export function canonicalHistory(view: Project): Project {
  const source = (view as HistoryView)[historySource];
  if (!source || source.project.id !== view.id) return view;
  const root = source.project;
  if (source.channel === "workbench") {
    const child = root.conversations?.some((c) => c.id === source.id);
    return {
      ...root,
      ...(child
        ? {
            conversations: root.conversations!.map((c) =>
              c.id === source.id ? { ...c, messages: view.messages } : c,
            ),
          }
        : { messages: view.messages }),
    };
  }
  const canvases = root.canvases?.map((c) =>
    c.id === source.id
      ? { ...c, nodes: view.nodes, canvasChat: view.canvasChat }
      : c,
  );
  return {
    ...root,
    canvases,
    ...(!canvases?.length || canvases[0].id === source.id
      ? { nodes: view.nodes, canvasChat: view.canvasChat }
      : {}),
  };
}
