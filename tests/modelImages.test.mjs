import { expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { desktopHandler, APP_URL, APP_ORIGIN } from "../desktop/protocol.mjs";
import {
  buildModelRequest,
  forwardModel,
  normalizeModelResult,
} from "../server/modelBridge.mjs";
import { parseImages, resolveReferenceImages } from "../server/modelImages.mjs";
const b64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const image = `data:image/png;base64,${b64}`;
it("ignores Gemini thought images and keeps only final images", () => {
  const data = {
    candidates: [
      {
        content: {
          parts: [
            { thought: true, inlineData: { mimeType: "image/png", data: b64 } },
            { inlineData: { mimeType: "image/png", data: b64 } },
          ],
        },
      },
    ],
  };
  expect(normalizeModelResult(data, "image", "gemini").images).toEqual([image]);
  data.candidates[0].content.parts.pop();
  expect(() => normalizeModelResult(data, "image", "gemini")).toThrow(
    "没有可用图片",
  );
});
it.each(["1K", "2K", "4K"])(
  "sends native Gemini %s configuration for generation and edits",
  (resolution) => {
    for (const images of [[], [image]]) {
      const result = buildModelRequest(
        request("gemini", {
          action: "image",
          prompt: "draw",
          messages: undefined,
          images,
          size: "2048x1152",
          imageResolution: resolution,
        }),
      );
      expect(
        JSON.parse(result.options.body).generationConfig.imageConfig,
      ).toEqual({ aspectRatio: "16:9", imageSize: resolution });
    }
  },
);
it("rejects unsupported Gemini ratios before a paid request", () => {
  expect(() =>
    buildModelRequest(
      request("gemini", {
        action: "image",
        prompt: "draw",
        messages: undefined,
        size: "1000x4200",
        imageResolution: "2K",
      }),
    ),
  ).toThrow("画幅比例");
});
const config = {
  baseUrl: "https://provider.example/v1",
  modelId: "vision",
  protocol: "openai",
};
const request = (protocol, extra = {}) => ({
  config: { ...config, protocol },
  token: "provider-secret",
  action: "chat",
  messages: [
    { role: "system", content: "Instructions" },
    { role: "user", content: "Describe this", images: [image] },
  ],
  ...extra,
});
it.each(['openai', 'gemini'])("preserves long image prompts in %s generation and editing", (protocol) => {
  const prompt = '完整产品描述与图内文案。'.repeat(20000) + '末尾要求必须保留';
  for (const images of [[], [image]]) {
    const { options } = buildModelRequest(request(protocol, { action: 'image', messages: undefined, prompt, images }));
    const sent = options.body instanceof FormData ? options.body.get('prompt') : protocol === 'gemini' ? JSON.parse(options.body).contents[0].parts[0].text : JSON.parse(options.body).prompt;
    expect(sent).toBe(prompt);
  }
});
it.each(["openai", "responses", "anthropic", "gemini"])(
  "carries actual image bytes in %s vision requests",
  (protocol) => {
    const { options } = buildModelRequest(request(protocol));
    const body = JSON.parse(options.body);
    expect(JSON.stringify(body)).toContain(b64);
    expect(JSON.stringify(body)).not.toContain('"images"');
    if (protocol === "openai")
      expect(body.messages[1].content[1]).toEqual({
        type: "image_url",
        image_url: { url: image },
      });
    if (protocol === "responses")
      expect(body.input[1].content[1]).toEqual({
        type: "input_image",
        image_url: image,
      });
    if (protocol === "anthropic")
      expect(body.messages[0].content[0].source).toEqual({
        type: "base64",
        media_type: "image/png",
        data: b64,
      });
    if (protocol === "gemini")
      expect(body.contents[0].parts[1].inlineData).toEqual({
        mimeType: "image/png",
        data: b64,
      });
  },
);
it("posts original bytes as multipart to images/edits and preserves the requested prompt", async () => {
  const r = buildModelRequest(
    request("openai", {
      action: "image",
      messages: undefined,
      prompt: "保留主体，背景换成蓝色",
      images: [image],
    }),
  );
  expect(r.url).toBe("https://provider.example/v1/images/edits");
  expect(r.options.headers["Content-Type"]).toBeUndefined();
  expect(r.options.body).toBeInstanceOf(FormData);
  expect(r.options.body.get("prompt")).toBe("保留主体，背景换成蓝色");
  expect(
    Buffer.from(await r.options.body.get("image").arrayBuffer()).toString(
      "base64",
    ),
  ).toBe(b64);
  expect(r.options.body.get("image").type).toBe("image/png");
});
it("supports multiple edit references and a custom edit endpoint", () => {
  const r = buildModelRequest(
    request("openai", {
      config: { ...config, imageEditPath: "/custom/edit" },
      action: "image",
      images: [image, image],
      prompt: "combine",
      messages: undefined,
    }),
  );
  expect(r.url).toBe("https://provider.example/v1/custom/edit");
  expect(r.options.body.getAll("image[]")).toHaveLength(2);
});
it("uses Gemini inline image parts for editing without requiring a separate endpoint", () => {
  const r = buildModelRequest(
    request("gemini", {
      action: "image",
      messages: undefined,
      prompt: "change background",
      images: [image],
    }),
  );
  const body = JSON.parse(r.options.body);
  expect(r.url).toContain(":generateContent");
  expect(body.contents[0].parts[1].inlineData.data).toBe(b64);
  expect(body.generationConfig.responseModalities).toContain("IMAGE");
});
it("resolves generated image URLs without exposing model keys or following redirects", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(Buffer.from(b64, "base64")))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ b64_json: b64 }] })),
    );
  const r = await forwardModel(
    request("openai", {
      action: "image",
      messages: undefined,
      prompt: "edit",
      images: ["https://images.example/source.png"],
    }),
    fetcher,
  );
  expect(r.ok).toBe(true);
  const imageRequest = fetcher.mock.calls[0][1];
  expect(imageRequest.headers.Authorization).toBeUndefined();
  expect(imageRequest.credentials).toBe("omit");
  expect(imageRequest.redirect).toBe("error");
  expect(fetcher.mock.calls[1][1].headers.Authorization).toBe(
    "Bearer provider-secret",
  );
});
it("rejects invalid, oversized, too many or credentialed references before contacting a model", async () => {
  for (const values of [
    ["data:image/png;base64,SGVsbG8="],
    Array(41).fill(image),
    ["data:image/png;base64," + "A".repeat(12 * 1024 * 1024)],
  ])
    expect(() => parseImages(values)).toThrow();
  const fetcher = vi.fn();
  for (const url of [
    "file:///secret.png",
    "https://name:secret@images.example/image.png",
    "http://remote.example/image.png",
  ])
    await expect(
      resolveReferenceImages({ images: [url] }, fetcher),
    ).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("fails an edit without silently generating a replacement or retrying", async () => {
  const fetcher = vi.fn(async () => new Response("missing", { status: 404 }));
  const r = await forwardModel(
    request("openai", {
      action: "image",
      messages: undefined,
      prompt: "edit",
      images: [image],
    }),
    fetcher,
  );
  expect(r.ok).toBe(false);
  expect(r.httpStatus).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain("/images/edits");
});
it("carries a >1 MB reference through the desktop bridge into a real multipart HTTP request", async () => {
  const bytes = Buffer.concat([
    Buffer.from(b64, "base64"),
    Buffer.alloc(1100 * 1024),
  ]);
  let received;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = await new Request("http://localhost", {
      method: "POST",
      headers: { "content-type": req.headers["content-type"] },
      body: Buffer.concat(chunks),
    }).formData();
    received = {
      url: req.url,
      prompt: form.get("prompt"),
      bytes: Buffer.from(await form.get("image").arrayBuffer()),
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: [{ b64_json: b64 }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const handler = desktopHandler("dist");
    const response = await handler(
      new Request(new URL("/api/studio/model", APP_URL), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Request": "model",
          Origin: APP_ORIGIN,
        },
        body: JSON.stringify({
          config: {
            ...config,
            baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
          },
          action: "image",
          prompt: "desktop edit",
          images: [`data:image/png;base64,${bytes.toString("base64")}`],
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).data.ok).toBe(true);
    expect(received.url).toBe("/v1/images/edits");
    expect(received.prompt).toBe("desktop edit");
    expect(received.bytes.equals(bytes)).toBe(true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
it("does not drop images when a protocol cannot generate edited output", () => {
  expect(() =>
    buildModelRequest(
      request("anthropic", {
        action: "image",
        prompt: "edit",
        images: [image],
        messages: undefined,
      }),
    ),
  ).toThrow("此协议未接入图片生成");
});

it("sends all sixteen references through the desktop bridge as original multipart images", async () => {
  const refs = Array(16).fill(image);
  const fetcher = vi.fn(async (_url, options) => {
    const files = options.body.getAll("image[]");
    expect(files).toHaveLength(16);
    for (const file of files)
      expect(Buffer.from(await file.arrayBuffer()).toString("base64")).toBe(
        b64,
      );
    return new Response(JSON.stringify({ data: [{ b64_json: b64 }] }));
  });
  const handler = desktopHandler("dist", {
    callModel: (input) => forwardModel(input, fetcher),
  });
  const response = await handler(
    new Request(APP_URL + "api/studio/model", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Request": "model",
        Origin: APP_ORIGIN,
      },
      body: JSON.stringify(
        request("openai", {
          action: "image",
          messages: undefined,
          prompt: "16 reference images",
          images: refs,
        }),
      ),
    }),
  );
  expect((await response.json()).data.ok).toBe(true);
  expect(fetcher).toHaveBeenCalledOnce();
});
it("accepts sixteen references across messages and rejects seventeen before any download", async () => {
  const fetcher = vi.fn();
  const result = await resolveReferenceImages(
    {
      messages: [
        { images: Array(8).fill(image) },
        { images: Array(8).fill(image) },
      ],
    },
    fetcher,
  );
  expect(result.messages.flatMap((m) => m.images)).toHaveLength(16);
  await expect(
    resolveReferenceImages(
      { images: Array(41).fill("https://images.example/ref.png") },
      fetcher,
    ),
  ).rejects.toThrow("40 张");
  expect(fetcher).not.toHaveBeenCalled();
});

it("reads and saves an actual generated PNG larger than the previous response and download limits", async () => {
  const { randomBytes, createHash } = await import("node:crypto");
  const sharp = (await import("sharp")).default;
  const { readImageSource } = await import("../desktop/image-files.cjs");
  const bytes = await sharp(randomBytes(3072 * 3072 * 3), {
    raw: { width: 3072, height: 3072, channels: 3 },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();
  expect(bytes.length).toBeGreaterThan(25 * 1024 * 1024);
  const result = await forwardModel(
    request("openai", { action: "image", messages: undefined, prompt: "test" }),
    async () =>
      new Response(
        JSON.stringify({ data: [{ b64_json: bytes.toString("base64") }] }),
      ),
  );
  expect(result.ok).toBe(true);
  const saved = await readImageSource(result.images[0]);
  expect(createHash("sha256").update(saved.bytes).digest("hex")).toBe(
    createHash("sha256").update(bytes).digest("hex"),
  );
  const size = await sharp(saved.bytes).metadata();
  expect([size.width, size.height]).toEqual([3072, 3072]);
}, 20000);
it("rejects a response declared above 2400 MB before buffering", async () => {
  const cancel = vi.fn();
  const result = await forwardModel(
    request("openai"),
    async () =>
      new Response(new ReadableStream({ cancel }), {
        headers: { "content-length": String(2401 * 1024 * 1024) },
      }),
  );
  expect(result.ok).toBe(false);
  expect(result.error).toContain("2400 MB");
  expect(cancel).toHaveBeenCalledOnce();
});
