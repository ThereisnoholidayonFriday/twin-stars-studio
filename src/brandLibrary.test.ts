import { expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import { buildProjectContext } from "./projectMemory";
import {
  ensureBrandLibrary,
  saveBrand,
  applyBrand,
  createBrand,
  editableBrandGuidance,
} from "./brandLibrary";
it("migrates all existing brand variants once and retains project contents", () => {
  const a = {
    ...makeProject("A", "fine"),
    brand: "品牌A",
    brandRules: "规则A",
  };
  const b = {
    ...makeProject("B", "fine"),
    brand: "品牌A",
    brandRules: "规则B",
  };
  const state = ensureBrandLibrary({ ...initialState(), projects: [a, b] });
  expect(state.brands).toHaveLength(2);
  expect(state.brands?.map((b) => b.brandRules)).toEqual(["规则A", "规则B"]);
  expect(state.projects[0].brandRules).toBe("规则A");
  expect(ensureBrandLibrary(state)).toBe(state);
});
it("applies font/logo snapshots and summary provenance without changing project language", () => {
  const project = { ...makeProject("English project"), language: "English" };
  const font = {
    id: "font-1",
    name: "Brand.ttf",
    type: "font/ttf",
    size: 40,
    status: "attached" as const,
    storageKey: "font-store",
  };
  const logo = {
    ...font,
    id: "logo-1",
    name: "Brand.ai",
    type: "application/postscript",
    storageKey: "logo-store",
  };
  const profile = {
    ...createBrand("Brand"),
    brandFontDocuments: [font],
    brandLogoDocuments: [logo],
    brandSummary: {
      modelId: "reader",
      generatedAt: "2026-11-06T00:00:00Z",
      sourceDocumentIds: ["manual"],
      warnings: ["visual review incomplete"],
    },
  };
  const state = saveBrand(
    { ...initialState(), projects: [project], brands: [] },
    profile,
  );
  const applied = applyBrand(state, profile.id, project.id).projects[0];
  expect(applied.language).toBe("English");
  expect(applied.brandFontDocuments).toEqual([font]);
  expect(applied.brandLogoDocuments).toEqual([logo]);
  expect(applied.brandFontDocuments?.[0]).not.toBe(font);
  expect(applied.brandSummary?.sourceDocumentIds).not.toBe(
    profile.brandSummary.sourceDocumentIds,
  );
  expect(applied.brandSummary?.warnings).not.toBe(
    profile.brandSummary.warnings,
  );
  const context = buildProjectContext({ ...applied, brandGuidance: { fonts: "", icons: "", layout: "标题左对齐", colors: "主色 #112233" } }, "生成品牌图");
  expect(context).toContain("标题左对齐");
  expect(context).toContain("主色 #112233");
  expect(context).toContain("Brand.ttf");
  expect(context).toContain("仅文件名");
});
it("moves legacy typography and logo rules into layout without repeatedly duplicating them", () => {
  const legacy = {
    brandGuidance: {
      fonts: "标题 24 pt",
      icons: "标志留白 8 px",
      layout: "左对齐",
      colors: "#ffffff",
    },
  };
  const guidance = editableBrandGuidance(legacy);
  expect(guidance.layout).toContain("标题 24 pt");
  expect(guidance.layout).toContain("标志留白 8 px");
  expect(guidance.layout).toContain("左对齐");
  expect(guidance.fonts).toBe("");
  expect(editableBrandGuidance({ brandGuidance: guidance })).toEqual(guidance);
  expect(legacy.brandGuidance.fonts).toBe("标题 24 pt");
});
it("moves previously uploaded fonts and logos into their new sections without losing originals", () => {
  const manual = {
    id: "manual",
    name: "brand.pdf",
    type: "application/pdf",
    size: 5,
    status: "attached" as const,
    storageKey: "manual",
  };
  const font = { ...manual, id: "font", name: "brand.otf", storageKey: "font" };
  const logo = { ...manual, id: "logo", name: "brand.svg", storageKey: "logo" };
  const brand = {
    ...createBrand("Existing"),
    brandDocuments: [manual, font, logo],
  };
  const state = ensureBrandLibrary({ ...initialState(), brands: [brand] });
  expect(state.brands?.[0].brandDocuments).toEqual([manual]);
  expect(state.brands?.[0].brandFontDocuments).toEqual([font]);
  expect(state.brands?.[0].brandLogoDocuments).toEqual([logo]);
  expect(ensureBrandLibrary(state)).toBe(state);
});
it("saves independent brands and applies a snapshot only to the selected project", () => {
  const p = makeProject("A", "fine"),
    other = makeProject("B", "fine");
  let state = { ...initialState(), projects: [p, other], brands: [] };
  const brand = {
    ...createBrand("品牌一"),
    brandRules: "白色背景",
    brandGuidance: {
      fonts: "字体A",
      layout: "留白",
      icons: "细线",
      colors: "#ffffff",
    },
    brandDocuments: [
      {
        id: "doc",
        name: "手册.pdf",
        type: "application/pdf",
        size: 10,
        status: "attached" as const,
        storageKey: "local-brand-file",
      },
    ],
  };
  state = saveBrand(state, brand) as typeof state;
  state = saveBrand(state, createBrand("品牌二")) as typeof state;
  state = applyBrand(state, brand.id, p.id) as typeof state;
  expect(state.projects[0].brand).toBe("品牌一");
  expect(state.projects[1]).toBe(other);
  expect(state.projects[0].brandDocuments).toEqual(brand.brandDocuments);
  expect(state.projects[0].brandGuidance).not.toBe(brand.brandGuidance);
  state = saveBrand(state, {
    ...brand,
    brandRules: "黑色背景",
  }) as typeof state;
  expect(state.projects[0].brandRules).toBe("白色背景");
  expect(state.brands).toHaveLength(2);
  state = applyBrand(state, brand.id, p.id) as typeof state;
  expect(state.projects[0].brandRules).toBe("黑色背景");
  state = saveBrand(state, { ...brand, archivedAt: "now" }) as typeof state;
  expect(applyBrand(state, brand.id, other.id)).toBe(state);
  state = saveBrand(state, { ...brand, archivedAt: undefined }) as typeof state;
  expect(applyBrand(state, brand.id, other.id).projects[1].brand).toBe(
    "品牌一",
  );
});
