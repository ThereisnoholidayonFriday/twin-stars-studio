import type { Project } from "./types";
import { studioCall } from "./studioServices";
const observed = new Map<string, string>();
// Called after the workspace save, independent of the currently visible page.
export async function observeProjectLearning(projects: Project[]) {
  if (!window.studioDesktop?.services) return;
  for (const project of projects) {
    if (project.workflowDemo) continue;
    const key = JSON.stringify([
      project.messages,
      project.canvasChat,
      project.conversations?.map((c) => c.messages),
      project.canvases?.map((c) => c.canvasChat),
      project.memory,
      project.skillBinding,
      project.brandProfileId,
    ]);
    if (observed.get(project.id) === key) continue;
    await studioCall("learning.observe", { project });
    observed.set(project.id, key);
  }
}
