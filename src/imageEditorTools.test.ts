import { describe, expect, it } from "vitest";
import { initializeCanvas, readPsd, writePsd, type PixelData } from "ag-psd";
import {
  buildEditorPhotoshopDocument,
  assertEditorExportBudget,
  createBlankEditorLayer,
  editorActionRequest,
} from "./imageEditorTools";
import type { EditorLayer } from "./types";

initializeCanvas(
  () => {
    throw new Error(
      "This byte round-trip should not require a rendered canvas",
    );
  },
  (width, height) => ({
    width,
    height,
    colorSpace: "srgb",
    data: new Uint8ClampedArray(width * height * 4),
  }),
);

const pixels = (): PixelData => ({
  width: 2,
  height: 2,
  data: new Uint8ClampedArray([
    255, 0, 0, 255, 0, 0, 0, 0, 0, 255, 0, 255, 0, 0, 255, 128,
  ]),
});

describe("image editor requests", () => {
  it("requires a specific edit or complete text replacement", () => {
    expect(() => editorActionRequest("quick")).toThrow("填写");
    expect(() => editorActionRequest("text", { oldText: "old" })).toThrow(
      "替换文字",
    );
    const request = editorActionRequest("text", {
      oldText: '42"',
      newText: "68\n件",
    });
    expect(request.params.preserveText).toBe(false);
    expect(request.prompt).toContain(JSON.stringify("68\n件"));
  });
  it("erases through the protected selection path, while quick edits use the full image", () => {
    expect(editorActionRequest("erase").params.repairScope).toBe("selection");
    expect(
      editorActionRequest("quick", { prompt: "暖灰色背景" }).params.repairScope,
    ).toBe("image");
    expect(editorActionRequest("split").params).toMatchObject({
      layerMode: "subject",
      extractText: false,
      repairOcclusion: false,
    });
    expect(
      editorActionRequest("split", { semantic: true, extractText: true })
        .params,
    ).toMatchObject({ layerMode: "semantic", extractText: true });
  });
  it("creates a truly empty layer with no text, source image or mask pixels", () => {
    const blank = createBlankEditorLayer(2000, 1200);
    expect(blank).toMatchObject({
      type: "blank",
      width: 2000,
      height: 1200,
      visible: true,
    });
    expect(blank.text).toBeUndefined();
    expect(blank.src).toBeUndefined();
    expect(blank.points).toBeUndefined();
  });
});

describe("Photoshop document export", () => {
  it("limits pixel allocations before creating canvases and does not count blank layers as bitmap buffers", () => {
    const blank = createBlankEditorLayer(4000, 4000);
    expect(
      assertEditorExportBudget(
        4000,
        4000,
        Array.from({ length: 100 }, () => blank),
      ),
    ).toBe(4000 * 4000 * 4 * 4);
    expect(() =>
      assertEditorExportBudget(
        4000,
        4000,
        Array.from({ length: 10 }, () => ({
          ...blank,
          type: "image" as const,
        })),
      ),
    ).toThrow("512 MB");
    expect(() => assertEditorExportBudget(40000, 40000, [])).toThrow("尺寸");
  });
  for (const psb of [false, true])
    it(`round trips real ${psb ? "PSB" : "PSD"} layer bytes, editable text, alpha and visibility`, () => {
      const blank = createBlankEditorLayer(2, 2);
      const layers: EditorLayer[] = [
        {
          id: "source",
          type: "image",
          name: "原图",
          src: "data:image/png;base64,unused",
          x: 0,
          y: 0,
          width: 2,
          height: 2,
          visible: false,
        },
        {
          id: "result",
          type: "image",
          name: "去背景结果",
          x: 0,
          y: 0,
          width: 2,
          height: 2,
          visible: true,
        },
        {
          id: "text",
          type: "text",
          name: "标题",
          text: "Twin Stars",
          x: 1,
          y: 1,
          width: 20,
          height: 10,
          fontSize: 8,
          fill: "#336699",
          visible: true,
        },
        { id: "mask", type: "mask", name: "选区", x: 0, y: 0, visible: true },
        blank,
      ];
      const source = buildEditorPhotoshopDocument(
        layers,
        new Map(
          layers
            .filter((layer) => layer.type !== "blank")
            .map((layer) => [layer.id, pixels()]),
        ),
        pixels(),
      );
      const bytes = writePsd(source, { psb, noBackground: true });
      expect(new DataView(bytes).getUint16(4)).toBe(psb ? 2 : 1);
      const decoded = readPsd(bytes, { useImageData: true });
      expect(decoded.width).toBe(2);
      expect(decoded.height).toBe(2);
      expect(decoded.children?.map((layer) => layer.name)).toEqual(
        layers.map((layer) => layer.name),
      );
      expect(decoded.children?.[0].hidden).toBe(true);
      expect(decoded.children?.[1].imageData?.data).toEqual(pixels().data);
      expect(decoded.children?.[2].text?.text).toBe("Twin Stars");
      expect(
        decoded.children?.[2].text?.transform?.map((value) => value || 0),
      ).toEqual([1, 0, 0, 1, 1, 1]);
      expect(decoded.children?.[3].hidden).toBe(true);
      expect(decoded.children?.[4].text).toBeUndefined();
      expect(
        decoded.children?.[4].imageData?.data.some((value) => value !== 0) ||
          false,
      ).toBe(false);
    });
  it("does not silently flatten or omit a layer that has no pixels", () => {
    const layers: EditorLayer[] = [
      {
        id: "missing",
        type: "image",
        name: "未读取图片",
        x: 0,
        y: 0,
        visible: true,
      },
    ];
    expect(() =>
      buildEditorPhotoshopDocument(layers, new Map(), pixels()),
    ).toThrow("未准备好");
  });
});
