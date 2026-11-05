import { it, expect } from "vitest";
import { buildModelRequest } from "../server/modelBridge.mjs";
import { describeModelRequest } from "../server/modelDiagnostics.mjs";
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ZkAAAAASUVORK5CYII=";
const base = {
  action: "image",
  token: "mock-key",
  prompt: "landscape",
  aspectRatio: "auto",
  imageResolution: "2K",
  size: "2048x2048",
};
it.each([false, true])(
  "omits fixed size from generic image requests, references=%s",
  (refs) => {
    const input = {
      ...base,
      config: {
        baseUrl: "https://example.com",
        modelId: "sample",
        protocol: "openai",
      },
      images: refs ? [png] : [],
    };
    const request = buildModelRequest(input);
    if (refs) {
      expect(request.options.body.has("size")).toBe(false);
      expect(request.options.body.has("image")).toBe(true);
    } else expect(JSON.parse(request.options.body)).not.toHaveProperty("size");
    expect(describeModelRequest(input, request).requestDetails).toContain(
      "Auto（未限定比例）",
    );
  },
);
it("retains native Gemini resolution without forcing aspectRatio", () => {
  const r = buildModelRequest({
    ...base,
    config: {
      baseUrl: "https://generativelanguage.googleapis.com",
      modelId: "gemini-image",
      protocol: "gemini",
    },
  });
  expect(JSON.parse(r.options.body).generationConfig.imageConfig).toEqual({
    imageSize: "2K",
  });
});
it.each(["evolink-gemini", "evolink-gpt"])(
  "does not restore a square default for %s",
  (imageAdapter) => {
    const r = buildModelRequest({
      ...base,
      config: {
        baseUrl: "https://api.evolink.ai",
        modelId: "sample",
        protocol: "openai",
        imageAdapter,
      },
    });
    const body = JSON.parse(r.options.body);
    expect(body).not.toHaveProperty("size");
    expect(body.quality || body.resolution).toBe("2K");
  },
);
it("preserves Apilio model and resolution without specifying a fixed ratio", () => {
  const r = buildModelRequest({
    ...base,
    config: {
      baseUrl: "https://api.apilio.ai",
      modelId: "gemini-nano-banana-2.1-4k",
      protocol: "openai",
      connectionMode: "auto",
    },
  });
  expect(JSON.parse(r.options.body)).toMatchObject({
    model: "gemini-nano-banana-2.1-4k",
    image_size: "2K",
  });
  expect(JSON.parse(r.options.body)).not.toHaveProperty("aspect_ratio");
});
