import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import MaterialImport from "./MaterialImport";
it("keeps folder import enabled above 200 MB and 250 files", () => {
  const html = renderToStaticMarkup(
    <MaterialImport
      selection={{
        session: "test",
        name: "大型项目",
        warnings: [],
        files: Array.from({ length: 300 }, (_, index) => ({
          id: String(index),
          name: `${index}.tif`,
          relativePath: `${index}.tif`,
          size: 15 * 1024 * 1024,
          supported: true,
          reason: "",
        })),
      }}
      onClose={() => {}}
      onImport={() => {}}
    />,
  );
  expect(html).toContain("总量不限");
  expect(html).toContain("4500.0");
  expect(html).not.toContain("/ 200 MB");
  expect(html).toMatch(/<button>导入并引用<\/button>/);
});
