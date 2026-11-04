import type { FolderMemory, LinkedFolder } from "./folderAgent";
import { validResourceSources, type ResourceSource } from "./projectResources";
export type ReadingNote = {
  id: string;
  text: string;
  sources: ResourceSource[];
  createdAt: string;
};
export const sourceKey = (s: ResourceSource) =>
  JSON.stringify([
    s.folderId,
    s.path,
    s.version,
    s.page,
    s.offset,
    s.imageIndex,
  ]);
export function readingNotes(memory: FolderMemory): ReadingNote[] {
  if (memory.readingNotes !== undefined)
    return memory.readingNotes
      .filter(
        (n) =>
          n &&
          typeof n.id === "string" &&
          typeof n.text === "string" &&
          Array.isArray(n.sources) &&
          n.sources.length > 0,
      )
      .slice(-30);
  // Old notes did not record individual provenance. Keep their actual full source set.
  return memory.sourceRecords?.length
    ? (memory.notes || [])
        .slice(-30)
        .map((text, i) => ({
          id: `legacy:${memory.modelId}:${i}:${text}`,
          text,
          sources: memory.sourceRecords!,
          createdAt: memory.sourceRecords!.at(-1)!.readAt,
        }))
    : [];
}
export async function verifiedReadingNotes(
  folders: LinkedFolder[],
  memories: FolderMemory[],
  scope: string | undefined,
  query: string,
) {
  const notes = [
    ...new Map(memories.flatMap(readingNotes).map((n) => [n.id, n])).values(),
  ];
  const sources = [
    ...new Map(
      notes.flatMap((n) => n.sources).map((s) => [sourceKey(s), s]),
    ).values(),
  ];
  const valid = new Set(
    (await validResourceSources(folders, sources, scope)).map(sourceKey),
  );
  const terms =
    query.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]{1,2}/g) || [];
  return notes
    .filter(
      (n) =>
        n.sources.length > 0 && n.sources.every((s) => valid.has(sourceKey(s))),
    )
    .map((n) => ({
      n,
      score: terms.reduce(
        (sum, t) => sum + Number(n.text.toLowerCase().includes(t)),
        0,
      ),
    }))
    .sort(
      (a, b) => b.score - a.score || b.n.createdAt.localeCompare(a.n.createdAt),
    )
    .slice(0, 30)
    .map(({ n }) => n);
}
export function removeReadingNotes(
  memories: Record<string, FolderMemory> | undefined,
  ids: Set<string>,
) {
  return Object.fromEntries(
    Object.entries(memories || {}).map(([key, m]) => {
      const remaining = readingNotes(m).filter((n) => !ids.has(n.id));
      // Drop cached dialogue/tool payloads too, so deleted notes cannot re-enter through old context.
      return [
        key,
        {
          ...m,
          messages: [],
          notes: remaining.map((n) => n.text),
          readingNotes: remaining,
          completedTools: [],
          sources: [],
          sourceRecords: [
            ...new Map(
              remaining.flatMap((n) => n.sources).map((s) => [sourceKey(s), s]),
            ).values(),
          ],
        },
      ];
    }),
  );
}
