import type { DocumentAsset, Project } from "./types";

export type BrandRuleSection = "layout" | "colors";
export type BrandSummarySources = {
  modelId: string;
  generatedAt: string;
  sourceDocumentIds: string[];
  sourceVersions?: Record<string, string>;
};
export type BrandRuleSource = {
  sourceId: string;
  documentId: string;
  documentName: string;
  version: string;
  kind: "text" | "image";
  locator: string;
  storageKey?: string;
  quote?: string;
  start?: number;
  end?: number;
};
export type BrandRule = {
  id: string;
  section: BrandRuleSection;
  origin: "document" | "ai";
  text: string;
  sources: BrandRuleSource[];
};
export type BrandSourcePacket = BrandRuleSource & { content?: string };

// Uploaded files have immutable, random storage keys. Parsing only adds a text
// cache and must not change their identity. Legacy text-only records also need
// to invalidate when their actual saved text changes.
export function brandDocumentVersion(document: DocumentAsset): string {
  let textVersion = "";
  if (!document.storageKey) {
    const text = document.content || "";
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < text.length; i++) {
      a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
      b = Math.imul(b ^ text.charCodeAt(i), 0x5bd1e995);
    }
    textVersion = `${text.length}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
  }
  return JSON.stringify([
    document.id, document.name, document.size, document.storageKey || textVersion,
    document.folderSource?.version || "",
  ]);
}

export function brandDocumentVersions(documents: DocumentAsset[]): Record<string, string> {
  return Object.fromEntries(documents.map(document => [document.id, brandDocumentVersion(document)]));
}

export function brandSummaryOutdated(
  documents: DocumentAsset[],
  summary?: { sourceDocumentIds: string[]; sourceVersions?: Record<string, string>; rules?: BrandRule[]; sectionSources?: Partial<Record<BrandRuleSection, BrandSummarySources>> } | null,
  section?: BrandRuleSection,
): boolean {
  if (!summary) return false;
  // Old conclusions never recorded a file version. Keep their text, but don't
  // present unverifiable old provenance as a current, verified summary.
  const current = brandDocumentVersions(documents);
  const sources = section
    ? summary.sectionSources ? (summary.sectionSources[section] ? [summary.sectionSources[section]!] : []) : [summary]
    : summary.sectionSources ? Object.values(summary.sectionSources) : [summary];
  return sources.some(source => !source.sourceVersions || documents.length !== source.sourceDocumentIds.length ||
    source.sourceDocumentIds.some(id => !current[id] || current[id] !== source.sourceVersions?.[id])) ||
    !!summary.rules?.filter(rule => !section || rule.section === section).some(rule =>
      rule.sources.some(source => current[source.documentId] !== source.version));
}

/** A same-path upload replaces the manual reference, retaining the old blob. */
export function mergeBrandManuals(current: DocumentAsset[], incoming: DocumentAsset[]): DocumentAsset[] {
  const result = [...current];
  for (const document of incoming) {
    const key = (document.relativePath || document.name).replace(/\\/g, "/").toLocaleLowerCase();
    const index = result.findIndex(item =>
      (item.relativePath || item.name).replace(/\\/g, "/").toLocaleLowerCase() === key,
    );
    if (index < 0) result.push(document);
    else result[index] = { ...document, id: result[index].id };
  }
  return result;
}

function responseJson(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    throw new Error("模型未返回完整的品牌规范来源记录；现有规范已保留。");
  }
}

/** Model-created page numbers and quotations never become trusted locators. */
export function parseBrandRules(text: string, packets: BrandSourcePacket[]): BrandRule[] {
  const value = responseJson(text);
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    !Array.isArray((value as { rules?: unknown }).rules))
    throw new Error("模型未返回带出处的 rules 规范列表；现有规范已保留。");
  const rows = (value as { rules: unknown[] }).rules;
  if (rows.length > 150) throw new Error("单次品牌规范过多，请调整模型输出后重试。");
  return rows.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw new Error("品牌规范条目格式不正确。");
    const rule = row as Record<string, unknown>;
    if ((rule.section !== "layout" && rule.section !== "colors") ||
      (rule.origin !== "document" && rule.origin !== "ai") ||
      typeof rule.text !== "string" || !rule.text.trim() || rule.text.length > 4000 ||
      !Array.isArray(rule.sources) || !rule.sources.length || rule.sources.length > 20)
      throw new Error("品牌规范条目缺少分区、类型、内容或实际出处。");
    const sources = rule.sources.map((input: unknown): BrandRuleSource => {
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw new Error("品牌规范出处格式不正确。");
      const ref = input as Record<string, unknown>;
      const packet = packets.find(source => source.sourceId === ref.sourceId);
      if (!packet) throw new Error("品牌规范引用了未提供的来源，请重新总结。");
      const quote = typeof ref.quote === "string" ? ref.quote : "";
      if (rule.origin === "document" && (packet.kind !== "text" || !quote.trim()))
        throw new Error("文档明确要求必须附带可核对的原文摘录；页面观察应标为 AI 解释。");
      const at = quote ? packet.content?.indexOf(quote) ?? -1 : -1;
      if (quote && (quote.length > 4000 || at < 0))
        throw new Error("品牌规范摘录与已读取原文不符，请重新总结。");
      const { content: _content, ...source } = packet;
      return {
        ...source,
        ...(quote ? { quote } : {}),
        ...(quote && packet.start !== undefined ? {
          start: packet.start + at, end: packet.start + at + quote.length,
        } : {}),
      };
    });
    return {
      id: `${packets[0]?.sourceId || "source"}:rule-${index + 1}`,
      section: rule.section,
      origin: rule.origin,
      // The explicit requirement remains verbatim. A model paraphrase belongs
      // in a separate AI interpretation and cannot silently alter an exact rule.
      text: rule.origin === "document"
        ? [...new Set(sources.map(source => source.quote!))].join("\n")
        : rule.text.trim(),
      sources,
    };
  });
}

export function combineBrandRules(rules: BrandRule[]): BrandRule[] {
  const result: BrandRule[] = [];
  for (const rule of rules) {
    const existing = result.find(item => item.section === rule.section && item.origin === rule.origin && item.text === rule.text);
    if (!existing) result.push({ ...rule, sources: rule.sources.map(source => ({ ...source })) });
    else for (const source of rule.sources) {
      if (!existing.sources.some(item => JSON.stringify(item) === JSON.stringify(source)))
        existing.sources.push({ ...source });
    }
  }
  return result;
}

export function brandRuleText(rules: BrandRule[], section: BrandRuleSection): string {
  return rules.filter(rule => rule.section === section).map(rule =>
    `【${rule.origin === "document" ? "文档明确要求" : "AI 解释"}】${rule.text}\n出处：${rule.sources.map(source => `${source.documentName} · ${source.locator}`).join("；")}`,
  ).join("\n\n");
}

export function validBrandRule(value: unknown): value is BrandRule {
  const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item);
  const text = (item: unknown, max: number) => typeof item === "string" && item.length > 0 && item.length <= max;
  if (!record(value) || !text(value.id, 1000) || !["layout", "colors"].includes(String(value.section)) ||
    !["document", "ai"].includes(String(value.origin)) || !text(value.text, 80000) ||
    !Array.isArray(value.sources) || !value.sources.length || value.sources.length > 10000) return false;
  return value.sources.every(source => record(source) &&
    text(source.sourceId, 1000) && text(source.documentId, 200) && text(source.documentName, 100000) &&
    text(source.version, 200000) && ["text", "image"].includes(String(source.kind)) && text(source.locator, 100000) &&
    (source.storageKey === undefined || text(source.storageKey, 1000)) &&
    (source.quote === undefined || text(source.quote, 4000)) &&
    (value.origin !== "document" || (source.kind === "text" && text(source.quote, 4000))) &&
    (source.start === undefined || (typeof source.start === "number" && Number.isSafeInteger(source.start) && source.start >= 0)) &&
    (source.end === undefined || (typeof source.end === "number" && Number.isSafeInteger(source.end) && source.end >= 0 && (source.start === undefined || source.end >= Number(source.start)))));
}

/** JSON export/import cannot carry local-file capabilities in nested sources. */
export function portableBrandSummary(summary: Project["brandSummary"]): Project["brandSummary"] {
  return summary ? {
    ...summary,
    sourceDocumentIds: [...summary.sourceDocumentIds], warnings: [...summary.warnings],
    sourceVersions: summary.sourceVersions ? { ...summary.sourceVersions } : undefined,
    sectionSources: summary.sectionSources ? Object.fromEntries(Object.entries(summary.sectionSources).map(([section, source]) => [section, { ...source, sourceDocumentIds: [...source.sourceDocumentIds], sourceVersions: source.sourceVersions ? { ...source.sourceVersions } : undefined }])) : undefined,
    rules: summary.rules?.map(rule => ({ ...rule, sources: rule.sources.map(({ storageKey: _storageKey, ...source }) => ({ ...source })) })),
  } : undefined;
}

/** Rebind verified, unchanged originals after copying local document records. */
export function remapBrandSummary(summary: Project["brandSummary"], before: DocumentAsset[], after: DocumentAsset[], verifiedOriginalVersions?: Record<string, string>): Project["brandSummary"] {
  if (!summary) return undefined;
  const pairs = new Map<string, { before: DocumentAsset; after: DocumentAsset }>();
  before.forEach((document, index) => {
    const target = after[index];
    if (target && (!verifiedOriginalVersions || target.storageKey)) pairs.set(document.id, { before: document, after: target });
  });
  const originalVersion = (document: DocumentAsset) => verifiedOriginalVersions?.[document.id] || brandDocumentVersion(document);
  const remapSourceId = (sourceId: string, oldId: string, newId: string) => sourceId.startsWith(`${oldId}:`) ? `${newId}${sourceId.slice(oldId.length)}` : sourceId;
  const remapVersions = (versions?: Record<string, string>) => versions ? Object.fromEntries(Object.entries(versions).map(([id, version]) => {
    const pair = pairs.get(id);
    return pair?.after ? [pair.after.id, version === originalVersion(pair.before) ? brandDocumentVersion(pair.after) : version] : [id, version];
  })) : undefined;
  return {
    ...summary,
    sourceDocumentIds: summary.sourceDocumentIds.map(id => pairs.get(id)?.after?.id || id),
    sourceVersions: remapVersions(summary.sourceVersions),
    sectionSources: summary.sectionSources ? Object.fromEntries(Object.entries(summary.sectionSources).map(([section, source]) => [section, {
      ...source, sourceDocumentIds: source.sourceDocumentIds.map(id => pairs.get(id)?.after?.id || id), sourceVersions: remapVersions(source.sourceVersions),
    }])) : undefined,
    rules: summary.rules?.map(rule => ({ ...rule, sources: rule.sources.map(source => {
      const pair = pairs.get(source.documentId);
      if (!pair?.after) return { ...source };
      const current = source.version === originalVersion(pair.before);
      return { ...source, documentId: pair.after.id,
        sourceId: remapSourceId(source.sourceId, source.documentId, pair.after.id),
        ...(current ? { version: brandDocumentVersion(pair.after), storageKey: pair.after.storageKey } : {}),
      };
    }) })),
  };
}
