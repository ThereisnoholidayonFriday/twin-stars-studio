import { expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { initialState, makeProject } from "./data";
import { buildAssetArchive, buildAssetExport, readExportMaterial, unfinishedExportItems, safeExportSegment, type ExportMaterial } from "./assetExports";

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

it('exports readable originals with a failure manifest and retries only unfinished files', async () => {
  const sample = makeProject('sample', 'quick', true).assets[0];
  const assets = [{ ...sample, id: 'ok', name: '原图.png' }, { ...sample, id: 'missing', name: '失效.png' }];
  const read = vi.fn(async (asset: ExportMaterial) => { if (asset.id === 'missing') throw new Error('来源已失效'); return { bytes: new Uint8Array([1, 2, 3]), extension: 'png' }; });
  const progress = vi.fn();
  const result = await buildAssetExport(initialState(), assets, { onProgress: progress }, read);
  expect(result.report.status).toBe('partial');
  expect(progress).toHaveBeenLastCalledWith(2, 2, '失效.png');
  const files = unzipSync(result.bytes!);
  expect(files['未分类/未分文件夹/原图.png']).toEqual(new Uint8Array([1, 2, 3]));
  expect(JSON.parse(strFromU8(files['导出失败清单.json']))).toEqual([expect.objectContaining({ id: 'missing', error: '来源已失效', status: 'failed' })]);
  const retry = unfinishedExportItems(assets, result.report);
  expect(retry.map(asset => asset.id)).toEqual(['missing']);
  const repaired = await buildAssetExport(initialState(), retry, {}, async () => ({ bytes: new Uint8Array([9]), extension: 'png' }));
  expect(repaired.report.items.map(item => item.id)).toEqual(['missing']);
  expect(repaired.report.status).toBe('downloaded');
});

it('cancels before packaging without claiming any file was saved', async () => {
  const sample = makeProject('sample', 'quick', true).assets[0], controller = new AbortController();
  const assets = [{ ...sample, id: 'one' }, { ...sample, id: 'two' }];
  const read = vi.fn(async () => { controller.abort(); return { bytes: new Uint8Array([1]), extension: 'png' }; });
  const result = await buildAssetExport(initialState(), assets, { signal: controller.signal }, read);
  expect(read).toHaveBeenCalledTimes(1);
  expect(result.bytes).toBeUndefined();
  expect(result.report.status).toBe('cancelled');
  expect(result.report.items.every(item => item.status === 'cancelled')).toBe(true);
  expect(unfinishedExportItems(assets, result.report)).toHaveLength(2);
});

it('keeps a useful missing-original report and never exports parsed document text as the original', async () => {
  const document = { id: 'doc', name: '品牌.pptx', type: 'application/octet-stream', size: 10, status: 'parsed' as const, content: 'only a summary' };
  await expect(readExportMaterial(document)).rejects.toThrow('不会以摘要替代');
  const result = await buildAssetExport(initialState(), [document]);
  expect(result.report.status).toBe('failed');
  const files = unzipSync(result.bytes!);
  expect(Object.keys(files).sort()).toEqual(['导出失败清单.json', '资产清单.json'].sort());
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
