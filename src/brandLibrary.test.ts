import { expect, it } from "vitest";
import { initialState, makeProject } from "./data";
import {
  ensureBrandLibrary,
  saveBrand,
  applyBrand,
  createBrand,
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
