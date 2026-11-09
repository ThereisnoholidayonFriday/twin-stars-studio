import { it, expect, vi } from "vitest";
import { resolveModelProfile } from "../server/modelProfile.mjs";
import { buildModelRequest, forwardModel } from "../server/modelBridge.mjs";
const config = (baseUrl, modelId = "exact-model", extra = {}) => ({
  connectionMode: "auto",
  baseUrl,
  modelId,
  category: "reasoning",
  ...extra,
});
it.each([
  ["https://api.xunkecloud.cn", "nano-banana-2.1", "openai", "standard"],
  ["https://api.apilio.ai", "gemini-nano-banana-2.1-4k", "openai", "standard"],
  ["https://api.anthropic.com", "claude-sonnet-4-5", "anthropic", "standard"],
  [
    "https://generativelanguage.googleapis.com",
    "gemini-2.5-pro",
    "gemini",
    "standard",
  ],
  [
    "https://generativelanguage.googleapis.com/v1beta/openai",
    "gemini-2.5-pro",
    "openai",
    "standard",
  ],
  ["https://custom.example/v1/responses", "gpt-5", "responses", "standard"],
  ["https://custom.example/v1/messages", "claude", "anthropic", "standard"],
  ["https://api.evolink.ai", "nano-banana-2", "openai", "evolink-gemini"],
  ["https://api.evolink.ai", "gpt-image-1", "openai", "evolink-gpt"],
])(
  "automatically resolves %s without guessing protocol from proxy model names",
  (url, id, protocol, adapter) => {
    const next = resolveModelProfile(config(url, id));
    expect(next.protocol).toBe(protocol);
    expect(next.imageAdapter).toBe(adapter);
    expect(next.modelId).toBe(id);
    expect(next.baseUrl).toBe(url);
  },
);
it("preserves legacy explicit protocols and adapters", () => {
  const original = {
    baseUrl: "https://custom.example",
    protocol: "gemini",
    imageAdapter: "standard",
    capabilities: ["text"],
    chatPath: "/native",
  };
  expect(resolveModelProfile(original)).toBe(original);
});
it("never derives declared capabilities or category from a model name", () => {
  const next = resolveModelProfile(
    config("https://api.xunkecloud.cn", "nano-banana-2.1"),
  );
  expect(next.category).toBe("reasoning");
  expect(next.capabilities).toBeUndefined();
  const declared = ["text", "vision", "image", "edit", "mask"];
  expect(resolveModelProfile(config("https://api.xunkecloud.cn", "nano-banana-2.1", { capabilities: declared })).capabilities).toBe(declared);
  expect(resolveModelProfile(config("https://api.xunkecloud.cn", "gpt-image-1", { capabilities: [] })).capabilities).toEqual([]);
});
it("honors exact model ID and native full endpoint in actual requests", () => {
  const apilio = buildModelRequest({
    config: config("https://api.apilio.ai", "gemini-nano-banana-2.1-4k"),
    token: "test-key",
    action: "image",
    prompt: "test",
    imageResolution: "2K",
  });
  expect(JSON.parse(apilio.options.body).model).toBe(
    "gemini-nano-banana-2.1-4k",
  );
  const native = buildModelRequest({
    config: config(
      "https://custom.example/v1beta/models/old-model:generateContent",
      "exact-model",
    ),
    token: "test-key",
    action: "test",
  });
  expect(native.url).toBe(
    "https://custom.example/v1beta/models/exact-model:generateContent",
  );
  expect(native.options.headers["x-goog-api-key"]).toBe("test-key");
});
it("tests an image member using only GET models, never image or chat POST", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ data: [{ id: "nano-banana-2.1" }] })),
  );
  const result = await forwardModel(
    {
      config: config("https://api.xunkecloud.cn", "nano-banana-2.1"),
      token: "test-key",
      action: "connection",
    },
    fetcher,
  );
  expect(result.ok).toBe(true);
  expect(result.connectionOnly).toBe(true);
  expect(result.modelAvailable).toBe(true);
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe("https://api.xunkecloud.cn/v1/models");
  expect(options.method).toBe("GET");
  expect(options.body).toBeUndefined();
});
it("does not report a model as verified if only the connection works", async () => {
  const result = await forwardModel(
    {
      config: config("https://api.xunkecloud.cn", "nano-banana-2.1"),
      token: "test-key",
      action: "connection",
    },
    async () => new Response(JSON.stringify({ data: [{ id: "other-model" }] })),
  );
  expect(result.ok).toBe(false);
  expect(result.connectionOnly).toBe(true);
  expect(result.modelAvailable).toBe(false);
});
it.each([401, 403, 404, 405, 500])(
  "keeps HTTP %s test failures and never retries with a paid call",
  async (status) => {
    const fetcher = vi.fn(async () => new Response("{}", { status }));
    const result = await forwardModel(
      {
        config: config("https://example.com"),
        token: "test-key",
        action: "connection",
      },
      fetcher,
    );
    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(status);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(result.connectionOnly).toBe(true);
  },
);
