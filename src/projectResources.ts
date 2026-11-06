import type { Project } from "./types";
import type { LinkedFolder } from "./folderAgent";
export type ResourceSource = {
  folderId: string;
  folderName: string;
  path: string;
  version: string;
  offset?: number;
  imageIndex?: number;
  page?: number;
  location?: string;
  ocr?: boolean;
  readAt: string;
};
export function projectFolders(
  project: Pick<Project, "linkedFolder" | "linkedFolders">,
): LinkedFolder[] {
  const folders =
    project.linkedFolders ??
    (project.linkedFolder ? [project.linkedFolder] : []);
  return [
    ...new Map(
      folders
        .filter(
          (f) => f && typeof f.id === "string" && typeof f.path === "string",
        )
        .map((f) => [f.id, f]),
    ).values(),
  ];
}
export function resourceScope(folders: LinkedFolder[], projectId = "project") {
  return folders.length
    ? `${projectId}:${folders
        .map((f) => f.id)
        .sort()
        .join("|")}`
    : projectId;
}
/** Both folder entry points update the project's shared links and keep user categories. */
export function linkedFolderPatch(project: Pick<Project, "linkedFolder" | "linkedFolders">, folder: LinkedFolder): Partial<Project> {
  const current = projectFolders(project);
  const existing = current.find(item => item.id === folder.id);
  return {
    linkedFolders: [...current.filter(item => item.id !== folder.id), { ...existing, ...folder }],
    linkedFolder: undefined,
    folderMemories: undefined,
  };
}
export async function validResourceSources(
  folders: LinkedFolder[],
  sources: ResourceSource[],
  scope?: string,
): Promise<ResourceSource[]> {
  const bridge = window.studioDesktop?.folder;
  if (!bridge) return [];
  const valid: ResourceSource[] = [];
  for (const folder of folders) {
    const all = sources.filter((s) => s.folderId === folder.id);
    for (let offset = 0; offset < all.length; offset += 100) {
      const group = all.slice(offset, offset + 100);
      try {
        const result = await bridge.tool(
          folder.id,
          { tool: "validate_sources", sources: group },
          scope,
        );
        if (result.ok && Array.isArray(result.sources))
          for (const source of result.sources)
            if (source.valid) valid.push(source);
      } catch {
        /* A disconnected directory cannot supply remembered facts. */
      }
    }
  }
  return valid;
}
