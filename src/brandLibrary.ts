import type { BrandProfile, Project, StudioState } from "./types";
import { now, uid } from "./utils";
function migrateBrandResources<
  T extends Pick<
    Project,
    "brandDocuments" | "brandFontDocuments" | "brandLogoDocuments"
  >,
>(profile: T): T {
  const fonts = (profile.brandDocuments || []).filter((document) =>
    /\.(ttf|otf|ttc|woff2?)$/i.test(document.name),
  );
  const logos = (profile.brandDocuments || []).filter((document) =>
    /\.(ai|jpe?g|png|svg|ico|icon)$/i.test(document.name),
  );
  if (!fonts.length && !logos.length) return profile;
  const moved = new Set([...fonts, ...logos].map((document) => document.id));
  const append = (
    previous: Project["documents"] = [],
    documents: Project["documents"],
  ) => [
    ...previous,
    ...documents.filter(
      (document) => !previous.some((existing) => existing.id === document.id),
    ),
  ];
  return {
    ...profile,
    brandDocuments: profile.brandDocuments?.filter(
      (document) => !moved.has(document.id),
    ),
    brandFontDocuments: append(profile.brandFontDocuments, fonts),
    brandLogoDocuments: append(profile.brandLogoDocuments, logos),
  };
}
export const brandFields = (
  p: Pick<
    Project,
    | "brand"
    | "language"
    | "brandRules"
    | "brandGuidance"
    | "brandDocuments"
    | "brandFontDocuments"
    | "brandLogoDocuments"
    | "brandSummary"
    | "brandRuleRevisions"
  >,
) => ({
  brand: p.brand,
  language: p.language,
  brandRules: p.brandRules,
  brandGuidance: p.brandGuidance ? { ...p.brandGuidance } : undefined,
  brandDocuments: p.brandDocuments?.map((d) => ({ ...d, ...(d.folderSource ? { folderSource: { ...d.folderSource } } : {}) })) || [],
  brandFontDocuments: p.brandFontDocuments?.map((d) => ({ ...d, ...(d.folderSource ? { folderSource: { ...d.folderSource } } : {}) })) || [],
  brandLogoDocuments: p.brandLogoDocuments?.map((d) => ({ ...d, ...(d.folderSource ? { folderSource: { ...d.folderSource } } : {}) })) || [],
  brandSummary: p.brandSummary
    ? {
        ...p.brandSummary,
        sourceDocumentIds: [...p.brandSummary.sourceDocumentIds],
        warnings: [...p.brandSummary.warnings],
        sourceVersions: p.brandSummary.sourceVersions ? { ...p.brandSummary.sourceVersions } : undefined,
        sectionSources: p.brandSummary.sectionSources ? Object.fromEntries(Object.entries(p.brandSummary.sectionSources).map(([section, source]) => [section, { ...source, sourceDocumentIds: [...source.sourceDocumentIds], sourceVersions: source.sourceVersions ? { ...source.sourceVersions } : undefined }])) : undefined,
        rules: p.brandSummary.rules?.map(rule => ({ ...rule, sources: rule.sources.map(source => ({ ...source })) })),
      }
    : undefined,
  brandRuleRevisions: p.brandRuleRevisions
    ? Object.fromEntries(Object.entries(p.brandRuleRevisions).map(([key, value]) => [key, { ...value }]))
    : undefined,
});
/** Keep legacy freeform rules accessible when their former sections become uploads. */
export function editableBrandGuidance(
  profile: Pick<Project, "brandGuidance">,
): NonNullable<Project["brandGuidance"]> {
  const previous = profile.brandGuidance;
  return {
    fonts: "",
    icons: "",
    layout: [
      previous?.layout,
      previous?.fonts?.trim() ? `字体与文字规范：\n${previous.fonts}` : "",
      previous?.icons?.trim() ? `图标与标志规范：\n${previous.icons}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    colors: previous?.colors || "",
  };
}
export function createBrand(brand = "未命名品牌"): BrandProfile {
  return {
    id: uid("brand"),
    version: 1,
    brand,
    language: "简体中文",
    brandRules: "",
    brandGuidance: { fonts: "", layout: "", icons: "", colors: "" },
    brandDocuments: [],
    brandFontDocuments: [],
    brandLogoDocuments: [],
    createdAt: now(),
    updatedAt: now(),
  };
}
export function ensureBrandLibrary(state: StudioState): StudioState {
  if (state.brands !== undefined) {
    const brands = state.brands.map(migrateBrandResources);
    const projects = state.projects.map(migrateBrandResources);
    return brands.some((brand, i) => brand !== state.brands![i]) ||
      projects.some((project, i) => project !== state.projects[i])
      ? { ...state, brands, projects }
      : state;
  }
  const brands: BrandProfile[] = [];
  const projects = state.projects.map((p) => {
    if (
      !p.brand?.trim() &&
      !p.brandRules?.trim() &&
      !p.brandDocuments?.length &&
      !p.brandFontDocuments?.length &&
      !p.brandLogoDocuments?.length &&
      !Object.values(p.brandGuidance || {}).some((v) => v.trim())
    )
      return p;
    const profile = migrateBrandResources({
      ...createBrand(),
      ...brandFields(p),
      id: `${p.id}-brand`,
      brand: p.brand || `${p.name} 品牌规范`,
    });
    brands.push(profile);
    return { ...migrateBrandResources(p), brandProfileId: profile.id };
  });
  return { ...state, brands, projects };
}
export function saveBrand(
  state: StudioState,
  profile: BrandProfile,
): StudioState {
  const current = ensureBrandLibrary(state);
  const previous = current.brands!.find(brand => brand.id === profile.id);
  const changed = !previous || JSON.stringify(brandFields(previous)) !== JSON.stringify(brandFields(profile));
  const value = migrateBrandResources({
    ...profile,
    version: previous ? brandVersion(previous) + (changed ? 1 : 0) : 1,
    updatedAt: now(),
  });
  return {
    ...current,
    brands: current.brands!.some((b) => b.id === profile.id)
      ? current.brands!.map((b) => (b.id === profile.id ? value : b))
      : [...current.brands!, value],
  };
}
export function applyBrand(
  state: StudioState,
  id: string,
  projectId: string,
  expected?: { brandVersion: number; projectFingerprint: string },
): StudioState {
  const brand = state.brands?.find((b) => b.id === id && !b.archivedAt);
  if (!brand) return state;
  const project = state.projects.find(project => project.id === projectId && !project.deletedAt);
  if (!project || (expected && (expected.brandVersion !== brandVersion(brand) ||
    expected.projectFingerprint !== brandProjectFingerprint(project)))) return state;
  const { language: _legacyLanguage, ...fields } = brandFields(brand);
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId && !p.deletedAt
        ? { ...p, ...fields, brandProfileId: id, brandProfileVersion: brandVersion(brand), updatedAt: now() }
        : p,
    ),
  };
}

export function brandVersion(brand: BrandProfile): number {
  return typeof brand.version === "number" && Number.isSafeInteger(brand.version) && brand.version > 0 ? brand.version : 1;
}

export function brandProjectFingerprint(project: Project): string {
  return JSON.stringify([project.brandProfileId, project.brandProfileVersion, brandFields(project)]);
}

export function previewBrandApplication(brand: BrandProfile, project: Project) {
  const documentNames = (documents?: Project["brandDocuments"]) => documents?.map(document => document.name).join("、") || "无";
  const sections = [
    { key: "brand", title: "品牌名称", before: project.brand, after: brand.brand },
    { key: "layout", title: "排版与留白", before: editableBrandGuidance(project).layout, after: editableBrandGuidance(brand).layout },
    { key: "colors", title: "色彩与背景", before: project.brandGuidance?.colors || "", after: brand.brandGuidance?.colors || "" },
    { key: "brandRules", title: "补充说明与保护要求", before: project.brandRules, after: brand.brandRules },
    ...(["brandDocuments", "brandFontDocuments", "brandLogoDocuments"] as const).map((key, index) => ({
      key, title: ["品牌手册", "字体包", "标志文件"][index],
      before: documentNames(project[key]), after: documentNames(brand[key]),
      // A replacement with the same filename still changes the applied bytes.
      changed: JSON.stringify(project[key] || []) !== JSON.stringify(brand[key] || []),
    })),
  ].map(section => ({ ...section, changed: "changed" in section ? section.changed : section.before !== section.after }));
  return {
    brandId: brand.id, brandVersion: brandVersion(brand), projectId: project.id,
    projectFingerprint: brandProjectFingerprint(project), sections,
  };
}
