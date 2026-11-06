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
  >,
) => ({
  brand: p.brand,
  language: p.language,
  brandRules: p.brandRules,
  brandGuidance: p.brandGuidance ? { ...p.brandGuidance } : undefined,
  brandDocuments: p.brandDocuments?.map((d) => ({ ...d })) || [],
  brandFontDocuments: p.brandFontDocuments?.map((d) => ({ ...d })) || [],
  brandLogoDocuments: p.brandLogoDocuments?.map((d) => ({ ...d })) || [],
  brandSummary: p.brandSummary
    ? {
        ...p.brandSummary,
        sourceDocumentIds: [...p.brandSummary.sourceDocumentIds],
        warnings: [...p.brandSummary.warnings],
      }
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
  const current = ensureBrandLibrary(state),
    value = migrateBrandResources({ ...profile, updatedAt: now() });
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
): StudioState {
  const brand = state.brands?.find((b) => b.id === id && !b.archivedAt);
  if (!brand) return state;
  const { language: _legacyLanguage, ...fields } = brandFields(brand);
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId && !p.deletedAt
        ? { ...p, ...fields, brandProfileId: id, updatedAt: now() }
        : p,
    ),
  };
}
