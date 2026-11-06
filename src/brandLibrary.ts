import type { BrandProfile, Project, StudioState } from "./types";
import { now, uid } from "./utils";
export const brandFields = (
  p: Pick<
    Project,
    "brand" | "language" | "brandRules" | "brandGuidance" | "brandDocuments"
  >,
) => ({
  brand: p.brand,
  language: p.language,
  brandRules: p.brandRules,
  brandGuidance: p.brandGuidance ? { ...p.brandGuidance } : undefined,
  brandDocuments: p.brandDocuments?.map((d) => ({ ...d })) || [],
});
export function createBrand(brand = "未命名品牌"): BrandProfile {
  return {
    id: uid("brand"),
    brand,
    language: "简体中文",
    brandRules: "",
    brandGuidance: { fonts: "", layout: "", icons: "", colors: "" },
    brandDocuments: [],
    createdAt: now(),
    updatedAt: now(),
  };
}
export function ensureBrandLibrary(state: StudioState): StudioState {
  if (state.brands !== undefined) return state;
  const brands: BrandProfile[] = [];
  const projects = state.projects.map((p) => {
    if (
      !p.brand?.trim() &&
      !p.brandRules?.trim() &&
      !p.brandDocuments?.length &&
      !Object.values(p.brandGuidance || {}).some((v) => v.trim())
    )
      return p;
    const profile = {
      ...createBrand(),
      ...brandFields(p),
      id: `${p.id}-brand`,
      brand: p.brand || `${p.name} 品牌规范`,
    };
    brands.push(profile);
    return { ...p, brandProfileId: profile.id };
  });
  return { ...state, brands, projects };
}
export function saveBrand(
  state: StudioState,
  profile: BrandProfile,
): StudioState {
  const current = ensureBrandLibrary(state),
    value = { ...profile, updatedAt: now() };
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
  return {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId && !p.deletedAt
        ? { ...p, ...brandFields(brand), brandProfileId: id, updatedAt: now() }
        : p,
    ),
  };
}
