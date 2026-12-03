import { describe, it, expect, vi } from "vitest";
import { createServer } from "node:http";
import {
  buildModelRequest,
  modelBaseUrl,
  forwardModel,
  modelMiddleware,
  normalizeModelResult,
} from "../server/modelBridge.mjs";
import { desktopHandler, APP_URL, APP_ORIGIN } from "../desktop/protocol.mjs";
const input = (overrides = {}) => ({
  action: "test",
  token: "test-secret",
  config: {
    baseUrl: "https://example.com/v1",
    modelId: "sample",
    protocol: "openai",
  },
  ...overrides,
});
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
describe("model transport contracts", () => {
  it("sends native alpha masks as a separate multipart PNG and never drops unsupported masks", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
    const request = input({ action: "image", prompt: "edit selected area", images: [png], mask: png });
    const wire = buildModelRequest(request);
    expect(wire.url).toBe("https://example.com/v1/images/edits");
    expect(wire.options.body.get("image").type).toBe("image/png");
    expect(wire.options.body.get("mask").type).toBe("image/png");
    expect(wire.options.body.getAll("image")).toHaveLength(1);
    expect(wire.options.body.get("mask").name).toBe("mask.png");
    expect(() => buildModelRequest({ ...request, images: [] })).toThrow("原始图片");
    expect(() => buildModelRequest({ ...request, action: "models" })).toThrow("蒙版");
    expect(() => buildModelRequest({ ...request, config: { ...request.config, protocol: "gemini" } })).toThrow("尚未接入原生蒙版");
    expect(() => buildModelRequest({ ...request, config: { ...request.config, imageAdapter: "evolink-gpt" } })).toThrow("尚未接入原生蒙版");
  });
  it("uses the provider answer budget and preserves partial text without marking it complete", async () => {
    const request = buildModelRequest(
      input({ action: "chat", messages: [{ role: "user", content: "hello" }] }),
    );
    expect(JSON.parse(request.options.body)).not.toHaveProperty('max_tokens');
    const result = await forwardModel(input(), async () =>
      json({
        choices: [
          { message: { content: "Partial answer" }, finish_reason: "length" },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.outputTruncated).toBe(true);
    expect(result.partialText).toBe("Partial answer");
    expect(result.text).toBeUndefined();
    expect(result.error).toContain("长度上限");
  });
  it.each(['openai', 'responses', 'gemini'])('omits optional %s output limits for automatic mode', protocol => {
    for (const maxOutputTokens of [undefined, null, 0]) {
      const request = buildModelRequest(input({ action: 'chat', config: { ...input().config, protocol, maxOutputTokens }, messages: [{ role: 'user', content: 'hello' }] }));
      const body = JSON.parse(request.options.body);
      expect(body).not.toHaveProperty('max_tokens');
      expect(body).not.toHaveProperty('max_completion_tokens');
      expect(body).not.toHaveProperty('max_output_tokens');
      expect(body.generationConfig || {}).not.toHaveProperty('maxOutputTokens');
    }
  });
  it('preserves explicit large limits, including the native MiMo completion parameter', () => {
    for (const [protocol, modelId, field] of [['openai','mimo-v2.6-pro','max_completion_tokens'], ['openai','gpt-5','max_completion_tokens'], ['openai','custom','max_tokens'], ['responses','custom','max_output_tokens'], ['anthropic','custom','max_tokens'], ['gemini','custom','maxOutputTokens']]) {
      const body = JSON.parse(buildModelRequest(input({ config: { ...input().config, protocol, modelId, maxOutputTokens: 131072 } })).options.body);
      expect((protocol === 'gemini' ? body.generationConfig : body)[field]).toBe(131072);
    }
    const body = JSON.parse(buildModelRequest(input({ config: { ...input().config, protocol: 'anthropic' } })).options.body);
    expect(body.max_tokens).toBe(8192); // Required by this protocol, not an optional unlimited field.
    for (const maxOutputTokens of [-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => buildModelRequest(input({ config: { ...input().config, maxOutputTokens } }))).toThrow('整数');
    }
  });
  it.each([
    "https://example.com",
    "https://example.com/",
    "https://example.com/v1/",
    "https://example.com/v1/chat/completions",
  ])("normalizes %s", (value) =>
    expect(modelBaseUrl(value)).toBe("https://example.com/v1"),
  );
  it.each([
    "https://key@example.com",
    "https://example.com?key=secret",
    "file:///tmp",
    "http://example.com",
    "https://example.com/#key",
  ])("rejects unsafe base %s", (value) =>
    expect(() => modelBaseUrl(value)).toThrow(),
  );
  it("preserves vendor prefixes and rejects absolute override paths", () => {
    expect(modelBaseUrl("https://example.com/compatible-mode/v1")).toContain(
      "/compatible-mode/v1",
    );
    expect(() =>
      buildModelRequest(
        input({
          config: {
            baseUrl: "https://example.com",
            modelId: "x",
            chatPath: "//other.com",
          },
        }),
      ),
    ).toThrow();
  });
  it.each(["openai", "responses", "anthropic", "gemini"])(
    "builds %s authentication and parses real text",
    async (protocol) => {
      const fixtures = {
        openai: {
          choices: [{ message: { content: "OK" } }],
          usage: { completion_tokens: 2 },
        },
        responses: {
          output: [
            { type: "message", content: [{ type: "output_text", text: "OK" }] },
          ],
        },
        anthropic: { content: [{ type: "text", text: "OK" }] },
        gemini: { candidates: [{ content: { parts: [{ text: "OK" }] } }] },
      };
      const request = input({
        config: { baseUrl: "https://example.com", modelId: "sample", protocol },
      });
      const fetcher = vi.fn(async () => json(fixtures[protocol]));
      const result = await forwardModel(request, fetcher);
      expect(result).toMatchObject({ ok: true, text: "OK", httpStatus: 200 });
      expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
      const [url, opts] = fetcher.mock.calls[0];
      expect(url).not.toContain("test-secret");
      expect(opts.redirect).toBe("error");
      expect(
        opts.headers[
          protocol === "anthropic"
            ? "x-api-key"
            : protocol === "gemini"
              ? "x-goog-api-key"
              : "Authorization"
        ],
      ).toContain("test-secret");
      const body = JSON.parse(opts.body);
      expect(JSON.stringify(body)).toContain("Reply with OK");
      if (protocol === "responses") expect(body.store).toBe(false);
    },
  );
  it("fetches and deduplicates paginated Gemini models", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          models: [{ name: "models/a", displayName: "A" }],
          nextPageToken: "cursor",
        }),
      )
      .mockResolvedValueOnce(
        json({ models: [{ name: "models/a" }, { name: "models/b" }] }),
      );
    const r = await forwardModel(
      input({
        action: "models",
        config: { baseUrl: "https://example.com/v1beta", protocol: "gemini" },
      }),
      fetcher,
    );
    expect(r.models.map((m) => m.id)).toEqual(["a", "b"]);
    expect(fetcher.mock.calls[1][0]).toContain("pageToken=cursor");
  });
  it("handles Claude pagination and rejects looping cursors", async () => {
    const fetcher = vi.fn(async () =>
      json({ data: [{ id: "a" }], has_more: true, last_id: "a" }),
    );
    const r = await forwardModel(input({ action: "models" }), fetcher);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("分页未完成");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([401, 403, 404, 429, 500])(
    "reports HTTP %i without leaking upstream keys",
    async (status) => {
      const r = await forwardModel(input(), async () =>
        json({ error: { message: "test-secret" } }, status),
      );
      expect(r).toMatchObject({ ok: false, httpStatus: status });
      expect(r.error).not.toContain("test-secret");
    },
  );
  it("rejects HTTP 200 HTML, empty bodies and semantic errors", async () => {
    for (const response of [
      new Response("<html>login</html>"),
      json({ choices: [] }),
      json({ error: { message: "secret" } }),
    ])
      expect((await forwardModel(input(), async () => response)).ok).toBe(
        false,
      );
  });
  it("does not treat reasoning-only text or asynchronous task ids as successful output", async () => {
    expect(
      (
        await forwardModel(input(), async () =>
          json({ choices: [{ message: { reasoning_content: "thinking" } }] }),
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await forwardModel(
          input({ action: "image", prompt: "circle" }),
          async () => json({ task_id: "queued" }),
        )
      ).ok,
    ).toBe(false);
  });
  it("accepts valid image bytes and blocks unsafe image URLs", async () => {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
    expect(
      (
        await forwardModel(
          input({ action: "image", prompt: "circle" }),
          async () => json({ data: [{ b64_json: png }] }),
        )
      ).images[0],
    ).toContain("data:image/png");
    expect(
      (
        await forwardModel(
          input({ action: "image", prompt: "circle" }),
          async () => json({ data: [{ url: "javascript:alert(1)" }] }),
        )
      ).ok,
    ).toBe(false);
  });
  it("waits beyond legacy deadlines and only cancels when explicitly stopped", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(
        (_url, options) =>
          new Promise((_, reject) =>
            options.signal.addEventListener("abort", () =>
              reject(new DOMException("abort", "AbortError")),
            ),
          ),
      );
      const controller = new AbortController();
      const pending = forwardModel(
        input({
          config: {
            baseUrl: "http://localhost:8080/v1",
            modelId: "x",
            timeoutSeconds: 3,
          },
        }),
        fetcher,
        controller.signal,
      );
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(fetcher.mock.calls[0][1].signal.aborted).toBe(false);
      controller.abort();
      const r = await pending;
      expect(r.ok).toBe(false);
      expect(r.error).toContain("已停止");
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it("accepts localhost without a key and rejects missing remote credentials before sending", async () => {
    expect(
      buildModelRequest(
        input({
          token: "",
          config: { baseUrl: "http://127.0.0.1:8080/v1", modelId: "local" },
        }),
      ).options.headers.Authorization,
    ).toBeUndefined();
    const fetcher = vi.fn();
    expect((await forwardModel(input({ token: "" }), fetcher)).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
describe("app model endpoints", () => {
  it("does not expose raw model calls through the static desktop protocol", async () => {
    const callModel = vi.fn(async () => ({ ok: true, text: "OK" })),
      handler = desktopHandler("dist", { callModel });
    const request = (origin) =>
      new Request(`${APP_URL}api/studio/model`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-studio-request": "model",
          origin,
        },
        body: JSON.stringify(input()),
      });
    expect((await handler(request(APP_ORIGIN))).status).toBe(404);
    expect((await handler(request("https://evil.example"))).status).toBe(404);
    expect(callModel).not.toHaveBeenCalled();
  });
  it("serves the same contract through the local HTTP bridge", async () => {
    const middleware = modelMiddleware(async () =>
      json({ choices: [{ message: { content: "OK" } }] }),
    );
    const server = createServer((req, res) =>
      middleware(req, res, () => {
        res.writeHead(404);
        res.end();
      }),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const headers = {
        "content-type": "application/json",
        "x-studio-request": "model",
        origin: base,
      };
      const response = await fetch(`${base}/api/studio/model`, {
        method: "POST",
        headers,
        body: JSON.stringify(input()),
      });
      expect((await response.json()).data).toMatchObject({
        ok: true,
        text: "OK",
      });
      expect(
        (
          await fetch(`${base}/api/studio/model`, {
            method: "POST",
            headers: { ...headers, origin: "https://evil.example" },
            body: "{}",
          })
        ).status,
      ).toBe(403);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

it.each([
  [
    "openai",
    {
      choices: [
        {
          finish_reason: "length",
          message: { content: "", reasoning_content: "private thinking" },
        },
      ],
    },
  ],
  [
    "responses",
    { incomplete_details: { reason: "max_output_tokens" }, output: [] },
  ],
  [
    "anthropic",
    {
      stop_reason: "max_tokens",
      content: [{ type: "text", text: '{"tool":' }],
    },
  ],
  [
    "gemini",
    {
      candidates: [
        {
          finishReason: "MAX_TOKENS",
          content: { parts: [{ text: "partial" }] },
        },
      ],
    },
  ],
])(
  "detects truncated %s replies without exposing reasoning or partial instructions",
  async (protocol, body) => {
    expect(() => normalizeModelResult(body, "chat", protocol)).toThrow(
      "长度上限",
    );
  },
);
it("preserves the output exhaustion marker across the API bridge", async () => {
  const result = await forwardModel(input(), async () =>
    json({
      choices: [
        {
          finish_reason: "length",
          message: { content: "", reasoning_content: "private thinking" },
        },
      ],
    }),
  );
  expect(result).toMatchObject({ ok: false, outputTruncated: true });
  expect(JSON.stringify(result)).not.toContain("private thinking");
});
