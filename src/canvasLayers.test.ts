import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvas, Image } from "@napi-rs/canvas";
import { separateCanvasLayers } from "./canvasLayers";
import type { ModelConfig } from "./types";

const modelRequest = vi.hoisted(() => vi.fn());
vi.mock("./modelApi", () => ({
  modelRequest,
}));
vi.mock("./modelReferences", () => ({
  prepareModelImages: async (images: { url: string }[]) =>
    images.map((image) => image.url),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  modelRequest.mockReset();
});

function png(alphas: number[], mask = false) {
  const canvas = createCanvas(3, 1),
    context = canvas.getContext("2d");
  const pixels = context.createImageData(3, 1);
  for (let index = 0; index < alphas.length; index++)
    pixels.data.set(
      mask
        ? [alphas[index], alphas[index], alphas[index], 255]
        : [198, 40, 40, alphas[index]],
      index * 4,
    );
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}
async function image(url: string) {
  const bitmap = new Image();
  await new Promise<void>((resolve, reject) => {
    bitmap.onload = () => resolve();
    bitmap.onerror = reject;
    bitmap.src = url;
  });
  return bitmap;
}
const model = {
  id: "image",
  category: "image",
  capabilities: ["edit"],
} as ModelConfig;
const planner = {
  id: "text",
  category: "reasoning",
  capabilities: ["vision"],
} as ModelConfig;

describe("semantic layer pixels", () => {
  for (const alphas of [
    [255, 255, 255],
    [255, 128, 80],
  ]) {
    it(`recomposes original alpha through feathered and overlapping masks: ${alphas.join(",")}`, async () => {
      vi.stubGlobal("Image", Image);
      vi.stubGlobal("document", { createElement: () => createCanvas(1, 1) });
      modelRequest.mockResolvedValueOnce({
        ok: true,
        text: JSON.stringify({
          parts: [
            { name: "first", description: "first" },
            { name: "overlap", description: "overlap" },
          ],
          texts: [],
        }),
      });
      modelRequest.mockResolvedValueOnce({
        ok: true,
        images: [png([0, 128, 255], true)],
      });
      modelRequest.mockResolvedValueOnce({
        ok: true,
        images: [png([0, 255, 128], true)],
      });
      const original = png(alphas);
      const layers = await separateCanvasLayers(
        { url: original, name: "synthetic" },
        model,
        { ...planner, category: "image", capabilities: ["text", "vision", "image", "edit"] },
        { layerMode: "semantic" },
        new AbortController().signal,
      );
      const output = createCanvas(3, 1),
        context = output.getContext("2d");
      for (const layer of layers)
        if (layer.visible && layer.src)
          context.drawImage(await image(layer.src), 0, 0);
      const recomposed = context.getImageData(0, 0, 3, 1).data;
      const expectedCanvas = createCanvas(3, 1),
        expectedContext = expectedCanvas.getContext("2d");
      expectedContext.drawImage(await image(original), 0, 0);
      const expected = expectedContext.getImageData(0, 0, 3, 1).data;
      for (let index = 0; index < expected.length; index++)
        expect(
          Math.abs(recomposed[index] - expected[index]),
        ).toBeLessThanOrEqual(2);
      expect(layers).toHaveLength(3);
      expect(recomposed[7]).toBeGreaterThanOrEqual(alphas[1] - 1);
    });
  }
});
