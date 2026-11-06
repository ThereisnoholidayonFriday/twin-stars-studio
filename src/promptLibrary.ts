import type { StudioState, Project, CanvasNodeData } from "./types";
import { now, uid } from "./utils";
import { canvasProject, patchCanvas } from "./projectCanvases";

export type PromptEntry = {
  id: string;
  title: string;
  kind: "template" | "prompt";
  prompt: string;
  negativePrompt: string;
  category: string;
  tags: string[];
  sourceTool: string;
  sourceUrl: string;
  preview: string;
  notes: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  source?: {
    projectId: string;
    canvasId?: string;
    nodeId: string;
    modelId?: string;
  };
};
export const builtinTemplates: PromptEntry[] = [
  [
    "完整画面反推",
    "实际观察参考图，按主体与结构、构图与机位、光线与阴影、材质与色彩、背景与环境、图内文字的顺序分析。先说明不可确认的信息，再输出一段完整可执行的中文生图提示词。不要臆造型号、焦距、品牌和不可见结构。",
  ],
  [
    "商业产品摄影",
    "实际观察产品参考图，提取可见外形、部件关系、材质、比例、拍摄机位、布光和接触阴影。输出保持产品身份的商业摄影提示词；将不能确定的参数另列，不把推测写成事实。",
  ],
  [
    "版式与视觉风格",
    "从参考图提取视觉层级、信息密度、留白、网格、字体气质、色彩关系和摄影风格。区分可迁移的设计规则与原图特定品牌内容，输出可复用的完整视觉提示词，不复制无法辨认的文字。",
  ],
].map(([title, prompt], index) => ({
  id: `builtin-reverse-${index}`,
  title,
  prompt,
  kind: "template",
  negativePrompt: "",
  category: "反推模板",
  tags: ["反推"],
  sourceTool: "内置",
  sourceUrl: "",
  preview: "",
  notes: "",
  favorite: false,
  createdAt: "2026-11-06T00:00:00Z",
  updatedAt: "2026-11-06T00:00:00Z",
}));
export const libraryEntries = (state: StudioState) =>
  state.promptLibrary ?? builtinTemplates;
export function createPromptEntry(
  patch: Partial<PromptEntry> = {},
): PromptEntry {
  return {
    id: uid("prompt"),
    title: "",
    kind: "prompt",
    prompt: "",
    negativePrompt: "",
    category: "",
    tags: [],
    sourceTool: "手动录入",
    sourceUrl: "",
    preview: "",
    notes: "",
    favorite: false,
    createdAt: now(),
    updatedAt: now(),
    ...patch,
  };
}
export function savePromptEntry(
  state: StudioState,
  entry: PromptEntry,
): StudioState {
  if (!entry.title.trim() || !entry.prompt.trim())
    throw new Error("请填写标题和提示词正文。");
  const value = {
    ...entry,
    title: entry.title.trim().slice(0, 200),
    updatedAt: now(),
  };
  const entries = libraryEntries(state);
  return {
    ...state,
    promptLibrary: entries.some((row) => row.id === value.id)
      ? entries.map((row) => (row.id === value.id ? value : row))
      : [...entries, value],
  };
}
export function safePromptImage(value: unknown): string {
  return typeof value === "string" &&
    value.length <= 14_000_000 &&
    /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value)
    ? value
    : "";
}
export function safePromptUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}
export function importPromptEntries(
  text: string,
  existing: PromptEntry[],
): { entries: PromptEntry[]; skipped: number } {
  if (text.length > 25_000_000)
    throw new Error("提示词文件超过 25 MB，请分批导入。");
  const value = JSON.parse(text);
  if (value?.format === "twin-stars-prompts" && value.version !== 1)
    throw new Error("不支持此提示词库版本，请使用版本 1 的导出文件。");
  const rows = Array.isArray(value)
    ? value
    : (value?.entries ??
      value?.cards ??
      value?.templates ??
      (typeof value?.prompt === "string" ? [value] : null));
  if (!Array.isArray(rows) || rows.length > 1000)
    throw new Error(
      "请选择提示词库 JSON、卡片数组或单张采集清单，每次最多 1000 条。",
    );
  const entries = [...existing];
  let skipped = 0;
  const string = (v: unknown, max = 100000) =>
    typeof v === "string" ? v.slice(0, max) : "";
  const staged: PromptEntry[] = rows.map((row, i) => {
    if (
      !row ||
      typeof row.prompt !== "string" ||
      !row.prompt.trim() ||
      row.prompt.length > 100000
    )
      throw new Error(
        `第 ${i + 1} 条缺少有效提示词或超过 10 万字；未导入任何条目。`,
      );
    let tags = row.tags;
    if (typeof tags === "string") {
      try {
        tags = JSON.parse(tags);
      } catch {
        tags = tags.split(/[,，]/);
      }
    }
    const dates: Partial<PromptEntry> = {};
    for (const key of ["createdAt", "updatedAt", "deletedAt"] as const)
      if (typeof row[key] === "string" && Number.isFinite(Date.parse(row[key])))
        dates[key] = row[key];
    const source =
      row.source &&
      typeof row.source.projectId === "string" &&
      typeof row.source.nodeId === "string"
        ? {
            projectId: string(row.source.projectId, 200),
            nodeId: string(row.source.nodeId, 200),
            canvasId: string(row.source.canvasId, 200) || undefined,
            modelId: string(row.source.modelId, 200) || undefined,
          }
        : undefined;
    return createPromptEntry({
      title: string(
        row.title || row.label || row.name || row.prompt.slice(0, 32),
        200,
      ),
      kind: row.kind === "template" || value?.templates ? "template" : "prompt",
      prompt: row.prompt,
      negativePrompt: string(row.negativePrompt ?? row.negative_prompt),
      tags: Array.isArray(tags)
        ? [
            ...new Set<string>(
              tags
                .filter((t) => typeof t === "string")
                .slice(0, 40)
                .map((t) => t.slice(0, 80)),
            ),
          ]
        : [],
      category: string(row.category, 120),
      sourceTool: string(row.sourceTool || row.source_tool || "导入", 120),
      sourceUrl: safePromptUrl(row.sourceUrl || row.pageUrl),
      preview: safePromptImage(row.preview || row.imageDataUrl || row.dataURL),
      notes: string(row.notes, 10000),
      favorite: row.favorite === true,
      ...dates,
      source,
    });
  });
  for (const entry of staged) {
    if (
      entries.some(
        (row) =>
          !row.deletedAt &&
          row.kind === entry.kind &&
          row.prompt === entry.prompt &&
          row.negativePrompt === entry.negativePrompt,
      )
    )
      skipped++;
    else entries.push(entry);
  }
  return { entries, skipped };
}
export function exportPromptEntries(
  entries: PromptEntry[],
  format: "json" | "md" | "txt",
) {
  if (format === "json")
    return JSON.stringify(
      { format: "twin-stars-prompts", version: 1, exportedAt: now(), entries },
      null,
      2,
    );
  return entries
    .map(
      (e) =>
        `${format === "md" ? "# " : ""}${e.title}\n${e.kind === "template" ? "反推模板" : "提示词收藏"} · ${e.category || "未分类"}\n标签：${e.tags.join("、")}\n来源：${e.sourceTool}${e.sourceUrl ? " · " + e.sourceUrl : ""}\n\n${e.prompt}${e.negativePrompt ? "\n\n负向提示词：\n" + e.negativePrompt : ""}${e.notes ? "\n\n备注：" + e.notes : ""}`,
    )
    .join("\n\n---\n\n");
}
export function promptFromNode(project: Project, nodeId: string): PromptEntry {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node?.data.prompt?.trim())
    throw new Error("当前节点没有可收藏的提示词。");
  const parentIds = [
    ...(Array.isArray(node.data.inputImageIds) ? node.data.inputImageIds : []),
    ...project.edges.filter((e) => e.target === node.id).map((e) => e.source),
  ];
  const image =
    node.data.url ||
    project.nodes.find((n) => parentIds.includes(n.id) && n.data.url)?.data.url;
  return createPromptEntry({
    title: node.data.label,
    prompt: node.data.prompt,
    preview: safePromptImage(image),
    sourceTool: "画布反推 / 创作",
    source: {
      projectId: project.id,
      canvasId: project.activeCanvasId,
      nodeId,
      modelId: String(node.data.generatedByModelId || node.data.modelId || ""),
    },
  });
}
export function usePromptOnCanvas(
  state: StudioState,
  entry: PromptEntry,
  projectId: string,
): StudioState {
  const owner = state.projects.find(
    (p) => p.id === projectId && !p.deletedAt && !p.archivedAt,
  );
  if (!owner || entry.deletedAt) throw new Error("请选择可用项目和提示词。");
  const p = canvasProject(owner),
    nodeId = uid("prompt");
  const data: CanvasNodeData = {
    kind: entry.kind === "template" ? "generate" : "prompt",
    label: entry.title,
    prompt:
      entry.prompt +
      (entry.negativePrompt ? "\n负向提示词：" + entry.negativePrompt : ""),
    ...(entry.kind === "template"
      ? { operation: "prompt-reverse", status: "添加参考图后反推" }
      : {}),
    promptLibraryId: entry.id,
  };
  const nodes = [
    ...p.nodes.map((n) => ({ ...n, selected: false })),
    {
      id: nodeId,
      type: "studio",
      position: {
        x: p.nodes.length
          ? Math.max(...p.nodes.map((n) => n.position.x)) + 380
          : 120,
        y: 120,
      },
      data,
      selected: true,
    },
  ];
  return {
    ...state,
    activeProjectId: projectId,
    activeMode: "canvas",
    view: "canvas",
    projects: state.projects.map((row) =>
      row.id === projectId
        ? patchCanvas(row, p.activeCanvasId!, { nodes })
        : row,
    ),
  };
}
