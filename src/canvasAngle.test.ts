import { afterEach, expect, it, vi } from "vitest";
import { canvasModelPrompt, requestCanvasModel, type CanvasModelInput } from "./canvasModel";
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const input: CanvasModelInput = {
  operation: "angle", prompt: "保留皮革纹理", references: [{url: png, name: "原图"}],
  params: {mode: "camera", rotation: -27, tilt: 12, zoom: 120, protectProduct: true},
  resolution: "4K", count: 1,
  model: {id: "image", name: "image", provider: "custom", protocol: "openai", baseUrl: "https://example.test/v1", modelId: "exact-image-model", category: "image", capabilities: ["image", "edit"], status: "unverified", concurrency: 1},
};
afterEach(() => vi.unstubAllGlobals());
it("sends camera controls and original reference through the image request", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({data: {ok: true, images: [png], elapsedMs: 1}})));
  vi.stubGlobal("fetch", fetcher);
  const result = await requestCanvasModel(input, new AbortController().signal);
  expect(result.ok).toBe(true);
  expect(result.images).toEqual([png]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const body = JSON.parse((fetcher.mock.calls as unknown as [string, RequestInit][])[0][1].body as string);
  expect(body.action).toBe("image");
  expect(body.images).toEqual([png]);
  expect(body.imageResolution).toBe("4K");
  for (const text of ["移动摄像头", "旋转：-27°", "倾斜：12°", "缩放：120%", "保护产品结构与标识：是", "保留皮革纹理"]) expect(body.prompt).toContain(text);
});
it("distinguishes subject rotation from moving the camera", () => {
  expect(canvasModelPrompt({...input, params: {...input.params, mode: "subject"}})).toContain("保持摄像头机位与背景不变，旋转主体本身");
});
it.each(["reference", "capability"])("rejects missing %s without contacting a model", async (missing) => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const result = await requestCanvasModel({...input, ...(missing === "reference" ? {references: []} : {model: {...input.model, capabilities: ["image"]}})},new AbortController().signal);
  expect(result.ok).toBe(false); expect(fetcher).not.toHaveBeenCalled();
});
