import { expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import {
  modelBaseUrl,
  buildModelRequest,
  forwardModel,
} from "../server/modelBridge.mjs";
import { kreaRequest, runKrea } from "../server/kreaImages.mjs";
import { detectModelCapabilities } from "../server/modelCapabilities.mjs";
const require = createRequire(import.meta.url);
const input = (
  action = "image",
  modelId = "openai/gpt-image-2.6-sunburst",
) => ({
  action,
  token: "offline-krea-test",
  config: { baseUrl: "https://api.krea.ai", modelId, protocol: "openai" },
  prompt: "A product on white",
  size: "2000x2000",
});
const response = (data) => Response.json(data);

it("keeps old Krea /v1 credentials usable without sharing keys across providers", () => {
  const {
    credentialEndpoint,
  } = require("../desktop/model-credential-endpoint.cjs");
  expect(credentialEndpoint("https://api.krea.ai/v1")).toBe(
    credentialEndpoint("https://api.krea.ai"),
  );
  expect(credentialEndpoint("https://api.other.invalid/v1")).not.toBe(
    credentialEndpoint("https://api.other.invalid"),
  );
  expect(credentialEndpoint("http://api.krea.ai/v1")).not.toBe(
    "https://api.krea.ai",
  );
});

it("uses native root, auth and canonical model path instead of OpenAI routes", () => {
  expect(modelBaseUrl("https://api.krea.ai/v1")).toBe("https://api.krea.ai");
  expect(() => modelBaseUrl("https://www.krea.ai/docs")).toThrow("网页地址");
  const request = buildModelRequest(input());
  expect(request.url).toBe(
    "https://api.krea.ai/generate/image/openai/gpt-image-2.6-sunburst",
  );
  expect(request.options.headers.Authorization).toBe(
    "Bearer offline-krea-test",
  );
  expect(JSON.parse(request.options.body)).toEqual({
    prompt: "A product on white",
    aspect_ratio: "1:1",
    resolution: "2K",
  });
  expect(
    JSON.parse(
      buildModelRequest({ ...input("image", "gpt-image-2"), size: "1464x600" })
        .options.body,
    ),
  ).toMatchObject({ width: 1464, height: 600 });
});
it("checks Key with GET jobs and identifies catalog without pretending it is account access", async () => {
  const calls = [];
  const r = await forwardModel(input("connection"), async (url, options) => {
    calls.push([url, options.method]);
    return response({ jobs: [] });
  });
  expect(r.ok).toBe(true);
  expect(r.modelAvailable).toBeUndefined();
  expect(r.notice).toContain("不代表账号权限");
  expect(calls).toEqual([["https://api.krea.ai/jobs?limit=1", "GET"]]);
  expect(r.models.some((m) => m.id === "openai/gpt-image-2.6-sunburst")).toBe(
    true,
  );
});
it("rejects text, unknown models, invalid sizes and masks before network requests", async () => {
  const fetcher = vi.fn();
  for (const value of [
    input("chat"),
    input("image", "not-a-krea-model"),
    { ...input(), size: "1464x600" },
    { ...input(), mask: "mask" },
  ]) {
    expect((await forwardModel(value, fetcher)).ok).toBe(false);
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(detectModelCapabilities(input().config).capabilities).toEqual([
    "image",
    "edit",
  ]);
});
it("uploads references once, submits once, polls backlog and uses completed result URLs", async () => {
  const png =
    "data:image/png;base64," +
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString("base64");
  const value = { ...input(), images: [png] };
  const calls = [],
    events = [];
  const fetcher = async (url, options) => {
    calls.push([url, options]);
    if (url.endsWith("/assets")) {
      expect(options.body).toBeInstanceOf(FormData);
      return response({ image_url: "https://cdn.krea.ai/ref.png" });
    }
    if (options.method === "POST") {
      expect(JSON.parse(options.body).image_urls).toEqual([
        "https://cdn.krea.ai/ref.png",
      ]);
      return response({ job_id: "job1", status: "backlogged" });
    }
    return response({
      job_id: "job1",
      status: "completed",
      result: { urls: ["https://cdn.krea.ai/output.png"] },
    });
  };
  const result = await runKrea(
    value,
    kreaRequest(value),
    fetcher,
    new AbortController().signal,
    (r) => r.json(),
    (e) => events.push(e),
    0,
  );
  expect(result.images).toEqual(["https://cdn.krea.ai/output.png"]);
  expect(calls.map((c) => c[1].method)).toEqual(["POST", "POST", "GET"]);
  expect(calls.at(-1)[0]).toBe("https://api.krea.ai/jobs/job1");
  expect(events.some((e) => e.stage === "queued" && e.taskId === "job1")).toBe(
    true,
  );
});
it("preserves job ID on polling errors and never submits it again", async () => {
  let calls = 0;
  const fetcher = async () =>
    ++calls === 1
      ? response({ job_id: "job2", status: "processing" })
      : new Response("", { status: 429, headers: { "Retry-After": "3" } });
  await expect(
    runKrea(
      input(),
      kreaRequest(input()),
      fetcher,
      new AbortController().signal,
      (r) => r.json(),
      undefined,
      0,
    ),
  ).rejects.toMatchObject({ taskId: "job2", status: 429, retryAfterMs: 3000 });
  expect(calls).toBe(2);
});
it("does not accept wrong IDs, arbitrary response links or failed-job results", async () => {
  for (const job of [
    {
      job_id: "job3",
      status: "failed",
      error: { code: "content_policy" },
      result: { urls: ["https://cdn.krea.ai/ignored.png"] },
    },
    {
      job_id: "job3",
      status: "completed",
      result: { urls: ["javascript:alert(1)"] },
    },
  ]) {
    await expect(
      runKrea(
        input(),
        kreaRequest(input()),
        async () => response(job),
        new AbortController().signal,
        (r) => r.json(),
        undefined,
        0,
      ),
    ).rejects.toMatchObject({ taskId: "job3" });
  }
  let calls = 0;
  await expect(
    runKrea(
      input(),
      kreaRequest(input()),
      async () =>
        response({
          job_id: ++calls === 1 ? "job3" : "wrong",
          status: "queued",
        }),
      new AbortController().signal,
      (r) => r.json(),
      undefined,
      0,
    ),
  ).rejects.toThrow("编号不匹配");
});
it("handles invalid credentials and reports 405 as configuration instead of outage", async () => {
  expect(
    await forwardModel(
      input("models"),
      async () => new Response("", { status: 401 }),
    ),
  ).toMatchObject({ ok: false, errorCategory: "authentication" });
  expect(
    await forwardModel(
      input(),
      async () => new Response("POST method not allowed", { status: 405 }),
    ),
  ).toMatchObject({ ok: false, errorCategory: "configuration" });
});
it("retries only explicit rate-limit rejection at most twice, never accepted job or quota", async () => {
  vi.useFakeTimers();
  try {
    const { createStudioModels } = require("../desktop/studio-models.cjs");
    const config = {
      id: "bounded-retry",
      baseUrl: "https://bounded-retry.invalid",
      modelId: "test",
    };
    let count = 0;
    const events = [];
    const service = createStudioModels({ list: async () => [] }, async () => {
      count++;
      return {
        ok: false,
        httpStatus: 429,
        errorCategory: "rate_limit",
        error: "limited",
      };
    });
    const call = service
      .call(config, "chat", {}, undefined, (e) => events.push(e), {
        platformQueue: true,
      })
      .catch((e) => e);
    await vi.advanceTimersByTimeAsync(1805000);
    expect((await call).message).toBe("limited");
    expect(count).toBe(3);
    expect(events.filter((e) => e.stage === "rate_limited")).toHaveLength(2);
    for (const extra of [{ taskId: "accepted" }, { errorCategory: "quota" }]) {
      count = 0;
      const noRetry = createStudioModels({ list: async () => [] }, async () => {
        count++;
        return {
          ok: false,
          httpStatus: 429,
          errorCategory: "rate_limit",
          error: "stop",
          ...extra,
        };
      });
      const value = noRetry
        .call(
          { ...config, baseUrl: config.baseUrl + "/" },
          "image",
          {},
          undefined,
          undefined,
          { platformQueue: true },
        )
        .catch((e) => e);
      await vi.advanceTimersByTimeAsync(905000);
      await value;
      expect(count).toBe(1);
    }
  } finally {
    vi.useRealTimers();
  }
});
