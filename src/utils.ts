import { isInlineParts } from './inlineContent';
import { resolveAutoImageSize, type ImageResolution } from './imageSizing';
import { validProjectMemory } from "./projectMemory";
import { portableBrandSummary, validBrandRule } from "./brandProvenance";
import { validAssetFolderReferences } from './assetFolderVersions';
import type { Asset, DocumentAsset, Project, StudioState } from "./types";
export const uid = (prefix = "id") => `${prefix}-${crypto.randomUUID()}`;
export const now = () => new Date().toISOString();
export const timeLabel = () =>
  new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
export const attemptLimit = (grade: Project["grade"]) =>
  ({ S: 4, A: 3, B: 2, C: 2 })[grade];
export function resolveSize(
  prompt: string,
  mode: "auto" | "manual",
  width: number,
  height: number,
  reference?: { width: number; height: number },
  _defaults?: { width: number; height: number },
  resolution: ImageResolution = '2K',
) {
  const valid = (n: number) => Number.isFinite(n) && n >= 64 && n <= 16384;
  if (mode === "manual")
    return {
      width,
      height,
      source: "手动设置",
      conflict: !valid(width) || !valid(height),
    };
  const result = resolveAutoImageSize(prompt, reference, resolution);
  return { ...result, source: result.sourceLabel };
}
export function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsDataURL(file);
  });
}
export async function importImage(file: File): Promise<Asset> {
  if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
  if (file.size > 25 * 1024 * 1024) throw new Error("单张图片请小于 25 MB");
  const url = await readFile(file);
  const dimensions = await new Promise<{ width: number; height: number }>(
    (resolve, reject) => {
      const image = new Image();
      image.onload = () =>
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error("无法读取这张图片"));
      image.src = url;
    },
  );
  return {
    id: uid("asset"),
    name: file.name,
    url,
    ...dimensions,
    version: 1,
    status: "source",
    origin: "import",
    createdAt: now(),
  };
}
export function downloadFile(
  name: string,
  content: string | Blob,
  type = "application/json",
) {
  const blob =
    content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Browser IndexedDB keys cannot grant access to attachments after project transfer. */
function portableDocument(document: DocumentAsset): DocumentAsset {
  const result: DocumentAsset = {
    id: document.id,
    name: document.name,
    type: document.type,
    size: document.size,
    status: document.status,
    ...(document.materialRole ? { materialRole: document.materialRole } : {}),
  };
  if (document.content !== undefined) result.content = document.content;
  if (document.reading || document.folderSource) result.reading = {
    state: document.reading?.state || (document.content ? 'ready' : 'unavailable'), warnings: [], locations: [], ...document.reading,
    version: document.folderSource?.version || document.reading!.version,
  };
  if (document.relativePath !== undefined)
    result.relativePath = document.relativePath;
  if (document.status !== "demo" && document.content === undefined)
    result.status = "attached";
  return result;
}

/** Export a portable record; source paths are provenance labels, never permission to read files. */
export function createProjectExport(project: Project) {
  const documents = (project.documents ?? []).map(portableDocument);
  const brandDocuments = project.brandDocuments?.map(portableDocument);
  const brandFontDocuments = project.brandFontDocuments?.map(portableDocument);
  const brandLogoDocuments = project.brandLogoDocuments?.map(portableDocument);
  const researchDocuments = project.researchDocuments?.map(portableDocument);
  const unavailableAttachments = [
    ...documents,
    ...(brandDocuments ?? []),
    ...(brandFontDocuments ?? []),
    ...(brandLogoDocuments ?? []),
    ...(researchDocuments ?? []),
  ].filter(
    (document) => document.status !== "demo",
  );
  return {
    format: "twin-stars-project",
    version: 1,
    project: {
      ...project,
      linkedFolder: undefined,
      linkedFolders: undefined,
      linkedAssetFolderIds: undefined,
      assetFolderReferences: undefined,
      folderMemories: undefined,
      documents,
      ...(brandDocuments ? { brandDocuments } : {}),
      ...(brandFontDocuments ? { brandFontDocuments } : {}),
      ...(brandLogoDocuments ? { brandLogoDocuments } : {}),
      brandSummary: portableBrandSummary(project.brandSummary),
      ...(researchDocuments ? { researchDocuments } : {}),
    },
    ...(unavailableAttachments.length
      ? {
          attachmentNotice: `包含 ${unavailableAttachments.length} 份文档，JSON 仅保留已解析正文和资料信息，不包含原文件。请使用项目资料包迁移原文件，或在导入后重新添加。`,
          missingOriginals: unavailableAttachments.map(({ id, name }) => ({ id, name })),
        }
      : {}),
  };
}

export async function exportProject(project: Project) {
  const { embedLocalMaterialImages } = await import('./materialImageReferences');
  downloadFile(
    `${project.name}.twinstars.json`,
    JSON.stringify(await embedLocalMaterialImages(createProjectExport(project)), null, 2),
  );
}
export function validateImportedProject(data: unknown): Project {
  const doc = data as { format?: string; version?: number; project?: Project };
  const p = doc?.project;
  if (
    doc?.format !== "twin-stars-project" ||
    doc.version !== 1 ||
    !p ||
    typeof p.name !== "string" ||
    !Array.isArray(p.assets) ||
    !Array.isArray(p.nodes) ||
    !Array.isArray(p.edges) ||
    !Array.isArray(p.tasks) ||
    !Array.isArray(p.messages) ||
    !Array.isArray(p.requirements)
  )
    throw new Error("不是有效的 Twin Stars v1 项目文件");
  const fail = (): never => {
    throw new Error("项目字段不完整或格式不受支持，请使用本软件导出的项目文件");
  };
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
  const str = (value: unknown, max = 100000) =>
    typeof value === "string" && value.length <= max;
  const finite = (value: unknown, min = -1000000, max = 1000000) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max;
  const oneOf = (value: unknown, values: string[]) =>
    typeof value === "string" && values.includes(value);
  const binding = (value: unknown) => value === undefined || record(value) && str(value.key, 1000) && str(value.specification, 1000000);
  const stringList = (value: unknown, limit: number) => value === undefined || Array.isArray(value) && value.length <= limit && value.every(item => str(item, 200));
  const relativePath = (value: unknown) =>
    str(value, 4096) &&
    !/[\u0000-\u001f]/.test(value as string) &&
    !/^(?:[A-Za-z]:|[/\\])/.test(value as string) &&
    !(value as string).split(/[/\\]/).includes("..");
  const resource = (value: unknown) => {
    if (
      typeof value !== "string" ||
      !/^(data:image\/(png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/=\s]+$|\/images\/(chair|interior)\.jpg$)/i.test(
        value,
      )
    )
      throw new Error("项目中包含不支持的图片地址");
  };
  const validSources = (value: unknown) =>
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= 100 &&
      value.every(
        (s) =>
          record(s) &&
          str(s.folderId, 200) &&
          str(s.folderName, 500) &&
          relativePath(s.path) &&
          str(s.version, 200) &&
          str(s.readAt, 100) &&
          (s.offset === undefined || finite(s.offset, 0, 10000000)) &&
          (s.imageIndex === undefined || finite(s.imageIndex, 0, 10000)) &&
          (s.page === undefined ||
            (Number.isInteger(s.page) && finite(s.page, 1, 100000))) &&
          (s.location === undefined || str(s.location, 1000)) &&
          (s.ocr === undefined || typeof s.ocr === "boolean"),
      ));
  const uniqueIds = (items: unknown[]) => {
    const ids = new Set<string>();
    for (const item of items) {
      if (!record(item) || !str(item.id, 200) || ids.has(item.id as string))
        fail();
      ids.add((item as Record<string, unknown>).id as string);
    }
  };
  if (
    !oneOf(p.category, ["quick", "set", "fine"]) ||
    !oneOf(p.stage, [
      "intake",
      "research",
      "directions",
      "samples",
      "production",
      "review",
      "complete",
    ]) ||
    !oneOf(p.grade, ["S", "A", "B", "C"]) ||
    !oneOf(p.sampleMode, ["single", "integrated"]) ||
    !finite(p.defaultWidth, 64, 16384) ||
    !finite(p.defaultHeight, 64, 16384)
  )
    fail();
  for (const key of [
    "subtitle",
    "platform",
    "brand",
    "language",
    "brandRules",
  ] as const)
    if (!str(p[key])) fail();
  if (p.mode !== undefined && !oneOf(p.mode, ["workbench", "canvas"])) fail();
  if (p.sourceProjectId !== undefined && !str(p.sourceProjectId, 200)) fail();
  if (
    p.localSourcePath !== undefined &&
    (!str(p.localSourcePath, 4096) || /[\u0000-\u001f]/.test(p.localSourcePath))
  )
    fail();
  if (p.generationModelId !== undefined && !str(p.generationModelId, 200))
    fail();
  if (p.brandGuidance !== undefined) {
    if (!record(p.brandGuidance)) fail();
    for (const key of ["fonts", "layout", "icons", "colors"] as const)
      if (!str(p.brandGuidance[key])) fail();
  }
  if (p.brandSummary !== undefined) {
    const summary = p.brandSummary;
    if (!record(summary) || !str(summary.modelId, 200) || !str(summary.generatedAt, 100) || !Number.isFinite(Date.parse(summary.generatedAt)) ||
      !Array.isArray(summary.sourceDocumentIds) || summary.sourceDocumentIds.length > 10000 || summary.sourceDocumentIds.some(id => !str(id, 200)) ||
      !Array.isArray(summary.warnings) || summary.warnings.length > 10000 || summary.warnings.some(warning => !str(warning, 32000))) fail();
    if (summary.sourceVersions !== undefined && (!record(summary.sourceVersions) || Object.keys(summary.sourceVersions).length > 10000 || Object.entries(summary.sourceVersions).some(([id, version]) => !str(id, 200) || !str(version, 200000)))) fail();
    if (summary.rules !== undefined && (!Array.isArray(summary.rules) || summary.rules.length > 10000 || !summary.rules.every(validBrandRule))) fail();
    if (summary.sectionSources !== undefined) {
      if (!record(summary.sectionSources) || Object.keys(summary.sectionSources).some(key => !["layout", "colors"].includes(key))) fail();
      for (const source of Object.values(summary.sectionSources)) {
        if (!record(source) || !str(source.modelId, 200) || !str(source.generatedAt, 100) || !Number.isFinite(Date.parse(source.generatedAt)) ||
          !Array.isArray(source.sourceDocumentIds) || source.sourceDocumentIds.length > 10000 || source.sourceDocumentIds.some(id => !str(id, 200)) ||
          (source.sourceVersions !== undefined && (!record(source.sourceVersions) || Object.keys(source.sourceVersions).length > 10000 || Object.entries(source.sourceVersions).some(([id, version]) => !str(id, 200) || !str(version, 200000))))) fail();
      }
    }
  }
  if (p.brandProfileVersion !== undefined && (!Number.isSafeInteger(p.brandProfileVersion) || p.brandProfileVersion < 1)) fail();
  if (p.brandRuleRevisions !== undefined) {
    if (!record(p.brandRuleRevisions) || Object.keys(p.brandRuleRevisions).some(key => !["layout", "colors"].includes(key))) fail();
    for (const revision of Object.values(p.brandRuleRevisions))
      if (!record(revision) || !str(revision.text) || !str(revision.updatedAt, 100) || !Number.isFinite(Date.parse(revision.updatedAt))) fail();
  }
  for (const key of [
    "mobile",
    "sourceExport",
    "optionsConfirmed",
    "outlineConfirmed",
  ] as const)
    if (typeof p[key] !== "boolean") fail();
  if (p.selectedDirection !== null && !str(p.selectedDirection, 100)) fail();
  for (const key of ["activeChatModelId", "linkedWorkbenchId"] as const)
    if (p[key] !== undefined && !str(p[key], 200)) fail();
  for (const key of [
    "participantModelIds",
    "selectedDirections",
    "researchAssetIds",
  ] as const)
    if (
      p[key] !== undefined &&
      (!Array.isArray(p[key]) ||
        p[key]!.length > 10000 ||
        p[key]!.some((id) => !str(id, 200)))
    )
      fail();
  if (p.selectedDirections?.some((id) => !oneOf(id, ["D1", "D2", "D3"])))
    fail();
  if (
    p.researchPath !== undefined &&
    (!str(p.researchPath, 4096) || /[\u0000-\u001f]/.test(p.researchPath))
  )
    fail();
  for (const key of ["competitorLinks", "referenceLinks"] as const)
    if (
      p[key] !== undefined &&
      (!Array.isArray(p[key]) ||
        p[key]!.length > 1000 ||
        p[key]!.some((link) => !str(link, 4096)))
    )
      fail();
  if (p.designSets !== undefined) {
    if (!Array.isArray(p.designSets) || p.designSets.length > 10000) fail();
    uniqueIds(p.designSets);
    const assets = new Set(p.assets.map((asset) => asset.id));
    for (const set of p.designSets)
      if (
        !str(set.name, 200) ||
        !oneOf(set.directionId, ["D1", "D2", "D3"]) ||
        typeof set.styleConfirmed !== "boolean" ||
        !Array.isArray(set.assetIds) ||
        set.assetIds.length > 10000 ||
        set.assetIds.some((id) => !str(id, 200) || !assets.has(id)) ||
        (set.sampleAssetId !== undefined &&
          (!str(set.sampleAssetId, 200) || !assets.has(set.sampleAssetId)))
      )
        fail();
  }
  for (const task of p.tasks) {
    for (const key of ["directionId", "designSetId", "inputAssetId"] as const)
      if (task[key] !== undefined && !str(task[key], 200)) fail();
    if (
      task.designSetId !== undefined &&
      !p.designSets?.some((set) => set.id === task.designSetId)
    )
      fail();
    if (
      task.inputAssetId !== undefined &&
      !p.assets.some((asset) => asset.id === task.inputAssetId)
    )
      fail();
  }
  if (p.cover !== '') resource(p.cover);
  if (p.workspaceSection !== undefined && !oneOf(p.workspaceSection, ['conversation', 'works', 'progress'])) fail();
  if (p.selectedWorkKey !== undefined && !str(p.selectedWorkKey, 1000)) fail();
  if (p.selectedCandidateByWork !== undefined && (!record(p.selectedCandidateByWork) || Object.keys(p.selectedCandidateByWork).length > 10000 || Object.entries(p.selectedCandidateByWork).some(([key, value]) => !str(key, 1000) || !str(value, 200)))) fail();
  for (const collection of [p.productionReviews, p.productionBlocks]) if (collection !== undefined) {
    if (!Array.isArray(collection) || collection.length > 100000) fail();
    uniqueIds(collection);
    for (const entry of collection) if (!str(entry.key, 1000) || !str(entry.createdAt, 100) || !Number.isFinite(Date.parse(entry.createdAt))) fail();
  }
  for (const review of p.productionReviews || []) if (!str(review.assetId, 200) || !str(review.specification, 1000000) || !str(review.note) || !oneOf(review.decision, ['approved', 'rejected', 'withdrawn'])) fail();
  for (const block of p.productionBlocks || []) if (!str(block.reason)) fail();
  for (const list of [
    p.assets,
    p.nodes,
    p.edges,
    p.tasks,
    p.messages,
    p.requirements,
    p.documents === undefined ? [] : p.documents,
    p.brandDocuments === undefined ? [] : p.brandDocuments,
    p.brandFontDocuments === undefined ? [] : p.brandFontDocuments,
    p.brandLogoDocuments === undefined ? [] : p.brandLogoDocuments,
    p.researchDocuments === undefined ? [] : p.researchDocuments,
  ]) {
    if (!Array.isArray(list) || list.length > 10000) fail();
    uniqueIds(list);
  }
  for (const item of [p, ...p.assets, ...p.messages]) {
    for (const key of ["archivedAt", "deletedAt", "pinnedAt", "purgedAt"] as const) {
      const value = (item as unknown as Record<string, unknown>)[key];
      if (
        value !== undefined &&
        (!str(value, 100) || !Number.isFinite(Date.parse(value as string)))
      )
        fail();
    }
  }
  for (const asset of p.assets) {
    if (!binding(asset.productionBinding)) fail();
    if (asset.materialRole !== undefined && !oneOf(asset.materialRole, ['product', 'requirements', 'training', 'reference', 'custom'])) fail();
    if (
      !str(asset.name) ||
      !finite(asset.width, 1, 16384) ||
      !finite(asset.height, 1, 16384) ||
      !finite(asset.version, 1, 100000) ||
      !oneOf(asset.status, [
        "source",
        "draft",
        "pending",
        "approved",
        "failed",
      ]) ||
      !oneOf(asset.origin, ["demo", "import", "canvas", "workbench"])
    )
      fail();
    resource(asset.url);
    if (asset.layers !== undefined) {
      if (!Array.isArray(asset.layers)) fail();
      uniqueIds(asset.layers);
      for (const layer of asset.layers) {
        if (
          !oneOf(layer.type, ["image", "text", "mask", "blank"]) ||
          !str(layer.name) ||
          !finite(layer.x) ||
          !finite(layer.y) ||
          typeof layer.visible !== "boolean"
        )
          fail();
        if (layer.type === "image") resource(layer.src);
        if (layer.text !== undefined && !str(layer.text)) fail();
        for (const key of [
          "width",
          "height",
          "fontSize",
          "rotation",
          "strokeWidth",
        ] as const)
          if (layer[key] !== undefined && !finite(layer[key])) fail();
        if (
          layer.points !== undefined &&
          (!Array.isArray(layer.points) ||
            layer.points.some((point) => !finite(point)))
        )
          fail();
      }
    }
  }
  const nodeIds = new Set(p.nodes.map((n) => n.id));
  if (p.memory !== undefined && !validProjectMemory(p.memory)) fail();
  if (p.composerDraft !== undefined && !isInlineParts(p.composerDraft)) fail();
  if (p.composerSession !== undefined) {
    const session = p.composerSession;
    const ids = (value: unknown) => Array.isArray(value) && value.length <= 10000 && value.every(id => str(id, 200));
    if (!record(session) || !ids(session.documentIds) || session.editingMessageId !== null && !str(session.editingMessageId, 200)) fail();
    if (session.productionWorkKey !== undefined && !str(session.productionWorkKey, 1000)) fail();
    if (session.beforeEdit !== null && (!record(session.beforeEdit) || !str(session.beforeEdit.text) || !ids(session.beforeEdit.images) || !ids(session.beforeEdit.documents))) fail();
  }
  if (p.canvasChat !== undefined) {
    if (!Array.isArray(p.canvasChat) || p.canvasChat.length > 10000) fail();
    uniqueIds(p.canvasChat);
    for (const message of p.canvasChat) {
      if (message.inlineParts !== undefined && !isInlineParts(message.inlineParts)) fail();
      if (
        !oneOf(message.role, ["user", "assistant"]) ||
        typeof message.content !== "string" ||
        !str(message.time, 100) ||
        !validSources(message.sourceRecords) ||
        (message.nodeIds !== undefined &&
          (!Array.isArray(message.nodeIds) ||
            message.nodeIds.length > 16 ||
            message.nodeIds.some((id) => !str(id, 200))))
      )
        fail();
    }
  }
  for (const node of p.nodes) {
    if (
      !record(node.data) ||
      !record(node.position) ||
      !finite(node.position.x) ||
      !finite(node.position.y) ||
      !str(node.data.label) ||
      !oneOf(node.type, [
        "studio",
        "image",
        "prompt",
        "generate",
        "result",
        "detail",
        "group",
      ]) ||
      !oneOf(node.data.kind, [
        "image",
        "prompt",
        "generate",
        "result",
        "detail",
        "group",
      ])
    )
      fail();
    if (node.data.url !== undefined) resource(node.data.url);
    if (!binding(node.data.productionBinding)) fail();
    if (node.data.prompt !== undefined && typeof node.data.prompt !== "string") fail();
    if (node.data.operation !== undefined && !str(node.data.operation, 100))
      fail();
    if (
      node.data.params !== undefined &&
      (!record(node.data.params) ||
        Object.keys(node.data.params).length > 100 ||
        Object.entries(node.data.params).some(
          ([key, value]) =>
            !str(key, 200) ||
            (typeof value === "string"
              ? !str(value)
              : typeof value !== "boolean" &&
                (typeof value !== "number" || !Number.isFinite(value))),
        ))
    )
      fail();
    if (
      node.data.outputSizeMode !== undefined &&
      !oneOf(node.data.outputSizeMode, ["auto", "original", "ratio", "custom"])
    )
      fail();
    if (node.data.ratio !== undefined && !str(node.data.ratio, 30)) fail();
    if (
      node.data.count !== undefined &&
      (!finite(node.data.count, 1, 16) || !Number.isInteger(node.data.count))
    )
      fail();
    if (
      node.data.attachmentIds !== undefined &&
      (!Array.isArray(node.data.attachmentIds) ||
        node.data.attachmentIds.some((id) => !str(id, 200)))
    )
      fail();
    if (node.data.angle !== undefined) {
      const angle = node.data.angle;
      if (
        !record(angle) ||
        !oneOf(angle.mode, ["subject", "camera"]) ||
        !finite(angle.rotation, -180, 180) ||
        !finite(angle.tilt, -60, 60) ||
        !finite(angle.zoom, 50, 200) ||
        (angle.framing !== undefined && !oneOf(angle.framing, ["original", "close", "medium", "wide"])) ||
        (angle.lockPose !== undefined && typeof angle.lockPose !== "boolean")
      )
        fail();
      if (angle.backReference !== undefined) {
        const back = angle.backReference;
        if (!record(back) || !str(back.name, 1000)) fail();
        resource(back.url);
      }
    }
    if (
      node.style &&
      Object.values(node.style).some(
        (v) => typeof v === "string" && /url\s*\(|expression|@import/i.test(v),
      )
    )
      fail();
    if (node.parentId) {
      let parentId: string | undefined = node.parentId;
      const visited = new Set([node.id]);
      while (parentId) {
        if (!nodeIds.has(parentId) || visited.has(parentId)) fail();
        visited.add(parentId);
        parentId = p.nodes.find((n) => n.id === parentId)?.parentId;
      }
    }
  }
  for (const edge of p.edges)
    if (
      !str(edge.source, 200) ||
      !str(edge.target, 200) ||
      !nodeIds.has(edge.source) ||
      !nodeIds.has(edge.target)
    )
      fail();
  for (const task of p.tasks)
    if (
      !str(task.name) ||
      !oneOf(task.status, [
        "queued",
        "running",
        "paused",
        "completed",
        "failed",
        "cancelled",
      ]) ||
      !finite(task.progress, 0, 100) ||
      !finite(task.attempts, 0, 100000)
    )
      fail();
  for (const msg of p.messages)
    if (
      (msg.inlineParts !== undefined && !isInlineParts(msg.inlineParts)) ||
      !str(msg.role, 200) ||
      typeof msg.text !== "string" ||
      !str(msg.time, 200) ||
      !validSources(msg.sourceRecords) ||
      (msg.modelId !== undefined && !str(msg.modelId, 200)) ||
      (msg.assetIds !== undefined &&
        (!Array.isArray(msg.assetIds) ||
          msg.assetIds.some((id) => !str(id, 200)))) ||
      (msg.documentIds !== undefined &&
        (!Array.isArray(msg.documentIds) || msg.documentIds.length > 10000 ||
          msg.documentIds.some((id) => !str(id, 200)))) ||
      (msg.action !== undefined && !oneOf(msg.action, ["chat", "image"]))
    )
      fail();
  for (const req of p.requirements)
    if (
      !str(req.title) ||
      !str(req.copy) ||
      !str(req.description) ||
      !str(req.size, 100) ||
      (req.resolution !== undefined && !str(req.resolution, 100)) ||
      (req.language !== undefined && !str(req.language, 100)) ||
      (req.purpose !== undefined && !str(req.purpose)) ||
      !stringList(req.colors, 128) || !stringList(req.languages, 64) ||
      (req.languageCopy !== undefined && (!record(req.languageCopy) || Object.keys(req.languageCopy).length > 64 || Object.entries(req.languageCopy).some(([language, copy]) => !str(language, 200) || !str(copy)))) ||
      (req.textless !== undefined && typeof req.textless !== 'boolean') ||
      (req.shareAcrossLanguages !== undefined && typeof req.shareAcrossLanguages !== 'boolean') ||
      (req.blockedReason !== undefined && !str(req.blockedReason)) ||
      (req.sources !== undefined && (!Array.isArray(req.sources) || req.sources.length > 2000 || req.sources.some(source => !record(source) || !str(source.documentId, 200) || !str(source.version, 200) || !str(source.location, 100000) || !str(source.quote, 100000)))) ||
      typeof req.confirmed !== "boolean"
    )
      fail();
  if (p.requirements.reduce((count, row) => count + Math.max(1, row.colors?.length || 0) * (row.textless && row.shareAcrossLanguages && !row.copy.trim() ? 1 : Math.max(1, row.languages?.length || 0)), 0) > 10000) fail();
  for (const doc of [
    ...(p.documents || []),
    ...(p.brandDocuments || []),
    ...(p.brandFontDocuments || []),
    ...(p.brandLogoDocuments || []),
    ...(p.researchDocuments || []),
  ]) {
    if (
      !str(doc.name) ||
      !str(doc.type) ||
      !finite(doc.size, 0, 100000000) ||
      !oneOf(doc.status, ["attached", "parsed", "demo"]) ||
      (doc.materialRole !== undefined && !oneOf(doc.materialRole, ['product', 'requirements', 'training', 'reference', 'custom'])) ||
      (doc.content !== undefined && !str(doc.content, 10000000)) ||
      (doc.storageKey !== undefined && !str(doc.storageKey, 1000)) ||
      (doc.relativePath !== undefined && !relativePath(doc.relativePath))
    )
      fail();
    if (doc.reading !== undefined) {
      const reading = doc.reading;
      if (!record(reading) || !oneOf(reading.state, ['ready', 'failed', 'unavailable']) || !str(reading.version, 200) || !Array.isArray(reading.warnings) || reading.warnings.some(item => !str(item)) || !Array.isArray(reading.locations) || reading.locations.length > 100000 || reading.locations.some(item => !record(item) || !str(item.label) || !str(item.text, 10000000)) || (reading.error !== undefined && !str(reading.error))) fail();
      if (reading.images !== undefined) {
        if (!Array.isArray(reading.images) || reading.images.length > 10000) fail();
        for (const image of reading.images) { if (!record(image) || !str(image.name) || !finite(image.width, 0, 100000) || !finite(image.height, 0, 100000)) fail(); resource(image.source); }
      }
    }
  }
  if (p.canvases !== undefined) {
    if (!Array.isArray(p.canvases) || !p.canvases.length || p.canvases.length > 1000) fail();
    uniqueIds(p.canvases);
    if (p.projectSchema !== 2 || !oneOf(p.kind, ['chat', 'decision', 'canvas'])) fail();
    const rootId = p.canvases[0].id;
    for (const [i, canvas] of p.canvases.entries()) {
      if (!str(canvas.name, 200) || (i === 0 ? canvas.parentId !== undefined : canvas.parentId !== rootId)) fail();
      for (const key of ['archivedAt', 'deletedAt', 'pinnedAt', 'purgedAt'] as const) if (canvas[key] !== undefined && (!str(canvas[key], 100) || !Number.isFinite(Date.parse(canvas[key]!)))) fail();
      validateImportedProject({ format: 'twin-stars-project', version: 1, project: { ...p, canvases: undefined, conversations: undefined, activeConversationId: undefined, nodes: canvas.nodes, edges: canvas.edges, viewport: canvas.viewport, canvasChat: canvas.canvasChat, composerDraft: canvas.composerDraft, canvasDraft: canvas.canvasDraft } });
    }
    if (p.activeCanvasId && !p.canvases.some(c => c.id === p.activeCanvasId)) fail();
  }
  if (p.conversations !== undefined) {
    if (!Array.isArray(p.conversations) || p.conversations.length > 1000) fail();
    uniqueIds(p.conversations);
    for (const chat of p.conversations) {
      if (!str(chat.name, 120) || !chat.name.trim() || chat.id === `${p.id}-chat` || (chat.archivedAt !== undefined && !str(chat.archivedAt, 100))) fail();
      for (const key of ['archivedAt', 'deletedAt', 'pinnedAt', 'purgedAt'] as const) if (chat[key] !== undefined && (!str(chat[key], 100) || !Number.isFinite(Date.parse(chat[key]!)))) fail();
      validateImportedProject({format:'twin-stars-project',version:1,project:{...p,canvases:undefined,conversations:undefined,activeConversationId:undefined,messages:chat.messages,composerDraft:chat.composerDraft,composerSession:chat.composerSession}});
    }
  }
  if (p.rootConversationState !== undefined) {
    if (!p.rootConversationState || typeof p.rootConversationState !== 'object' || Array.isArray(p.rootConversationState)) fail();
    if (p.rootConversationState.name !== undefined && (!str(p.rootConversationState.name, 120) || !p.rootConversationState.name.trim())) fail();
    for (const key of ['archivedAt', 'deletedAt', 'pinnedAt', 'purgedAt'] as const) if (p.rootConversationState[key] !== undefined && (!str(p.rootConversationState[key], 100) || !Number.isFinite(Date.parse(p.rootConversationState[key]!)))) fail();
  }
  if (p.activeConversationId !== undefined && p.activeConversationId !== `${p.id}-chat` && !p.conversations?.some(c=>c.id===p.activeConversationId&&!c.archivedAt&&!c.deletedAt&&!c.purgedAt)) fail();
  const documents = (p.documents || []).map(portableDocument);
  const brandDocuments = p.brandDocuments?.map(portableDocument);
  const brandFontDocuments = p.brandFontDocuments?.map(portableDocument);
  const brandLogoDocuments = p.brandLogoDocuments?.map(portableDocument);
  const researchDocuments = p.researchDocuments?.map(portableDocument);
  const unavailableAttachments = [
    ...documents,
    ...(brandDocuments ?? []),
    ...(brandFontDocuments ?? []),
    ...(brandLogoDocuments ?? []),
    ...(researchDocuments ?? []),
  ].filter(
    (document) => document.status !== "demo",
  );
  const detachedKeys = [
    ...(p.documents || []),
    ...(p.brandDocuments || []),
    ...(p.brandFontDocuments || []),
    ...(p.brandLogoDocuments || []),
    ...(p.researchDocuments || []),
  ].some((document) => document.storageKey !== undefined);
  const messages = [...p.messages];
  if (unavailableAttachments.length || detachedKeys)
    messages.push({
      id: uid("msg"),
      role: "system",
      time: now(),
      text: unavailableAttachments.length
        ? `导入提示：${unavailableAttachments.length} 份文档保留了已解析正文与资料记录，JSON 不包含原文件。请使用项目资料包或重新上传所需原文件；本地存储绑定已清除。`
        : "导入提示：附件的本地存储绑定已清除，可用文本已保留；如需打开原始文件，请重新上传。",
    });
  return {
    ...p,
    // Library source identities are local to the originating installation.
    assets: p.assets.map(({ sharedAssetId: _sharedAssetId, ...asset }) => asset),
    canvasUndo: undefined,
    canvases: p.canvases?.map(canvas => ({ ...canvas, canvasUndo: undefined })),
    linkedFolder: undefined,
    linkedFolders: undefined,
    linkedAssetFolderIds: undefined,
    assetFolderReferences: undefined,
    folderMemories: undefined,
    id: uid("project"),
    activeConversationId: p.conversations?.some(c=>c.id===p.activeConversationId) ? p.activeConversationId : undefined,
    brandProfileId: undefined,
    brandSummary: portableBrandSummary(p.brandSummary),
    archivedAt: undefined,
    deletedAt: undefined,
    autoRunPaused: true,
    // Imported project files cannot authorize automatic paid execution.
    maxWorkflow: undefined,
    entryRequest: undefined,
    skillRunId: undefined,
    skillBinding: undefined,
    documents,
    ...(brandDocuments ? { brandDocuments } : {}),
    ...(brandFontDocuments ? { brandFontDocuments } : {}),
    ...(brandLogoDocuments ? { brandLogoDocuments } : {}),
    ...(researchDocuments ? { researchDocuments } : {}),
    messages,
    updatedAt: now(),
  };
}
export function recoverState(state: StudioState): StudioState {
  return {
    ...state,
    projects: state.projects.map((p) => ({
      ...p,
      entryRequest: undefined,
      assetFolderReferences: validAssetFolderReferences(p.assetFolderReferences),
      conversations: p.conversations?.map(chat => ({...chat,messages:chat.messages.map(message => message.delivery === 'pending' ? {...message,delivery:'failed' as const,errorDetail:'软件已重启，上次请求已中断。'} : message)})),
      messages: p.messages.map((message) =>
        message.delivery === "pending"
          ? {
              ...message,
              delivery: "failed" as const,
              errorDetail: "软件已重启，上次请求已中断。",
            }
          : message,
      ),
      tasks: p.tasks.map((t) =>
        t.status === "running" || t.status === "queued"
          ? { ...t, status: "paused", error: "演示已暂停，可继续运行" }
          : t,
      ),
    })),
  };
}
