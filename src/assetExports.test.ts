import { expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { initialState, makeProject } from "./data";
import { buildAssetArchive, safeExportSegment } from "./assetExports";

it("exports embedded originals without fetch when desktop CSP blocks data requests", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Blocked by CSP"));
  try {
    const bytes = new Uint8Array([137, 80, 78, 71, 0, 255, 44]);
    const asset = { ...makeProject("Sample", "quick", true).assets[0], name: "original.png", url: "data:image/png;base64," + btoa(String.fromCharCode(...bytes)) };
    const archive = unzipSync(await buildAssetArchive(initialState(), [asset]));
    expect(Object.values(archive).some(value => value.length === bytes.length && value.every((byte, index) => byte === bytes[index]))).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  } finally { fetcher.mockRestore(); }
});

it("exports actual original bytes with category/folder hierarchy, unique names, and tags", async () => {
  const sample = makeProject("Sample", "quick", true).assets[0];
  const state = {
    ...initialState(),
    assetCategories: [{ id: "c", name: "产品" }],
    assetFolders: [
      { id: "f", name: "红光垫", categoryId: "c" },
      { id: "child", name: "详情", parentId: "f" },
    ],
    sharedAssets: [
      {
        ...sample,
        id: "a",
        name: "封面.png",
        folderId: "child",
        tags: ["红光"],
      },
      { ...sample, id: "b", name: "封面.png", folderId: "child" },
    ],
  };
  const bytes = new Uint8Array([137, 80, 78, 71, 0, 255, 44]);
  const archive = await buildAssetArchive(
    state,
    state.sharedAssets,
    async () => ({ bytes, extension: "png" }),
  );
  const entries = unzipSync(archive);
  expect(entries["产品/红光垫/详情/封面.png"]).toEqual(bytes);
  expect(entries["产品/红光垫/详情/封面 (2).png"]).toEqual(bytes);
  const manifest = JSON.parse(strFromU8(entries["资产清单.json"]));
  expect(manifest[0]).toMatchObject({ tags: ["红光"], category: "产品" });
  expect(Object.keys(entries)).toHaveLength(3);
});
it("sanitizes unsafe paths and reports failed original reads instead of incomplete ZIPs", async () => {
  for (const name of ["../escape", "a\\b", "..", "CON", "a:"])
    expect(safeExportSegment(name)).not.toMatch(/^\.+$|[/\\:]|^CON$/i);
  const asset = {
    ...makeProject("Sample", "quick", true).assets[0],
    name: "test.png",
  };
  await expect(
    buildAssetArchive(initialState(), [asset], async () => {
      throw new Error("原图不存在");
    }),
  ).rejects.toThrow("原图不存在");
  await expect(buildAssetArchive(initialState(), [])).rejects.toThrow("先选择");
});
