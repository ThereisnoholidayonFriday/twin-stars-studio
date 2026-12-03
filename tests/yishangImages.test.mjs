import { afterEach, it, expect, vi } from "vitest";
import { buildModelRequest, forwardModel } from "../server/modelBridge.mjs";
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ZkAAAAASUVORK5CYII=";
const input = {
  action: "image",
  token: "private-test-key",
  prompt: "private test prompt",
  images: [],
  size: "2048x880",
  imageResolution: "2K",
  config: {
    baseUrl: "https://api.xunkecloud.cn",
    modelId: "nano-banana-2.1",
    protocol: "openai",
  },
};
const json = (data) =>
  new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
  });
const task = (status, extra = {}) =>
  json({ code: "success", data: { id: "img_task123", status, ...extra } });
afterEach(() => vi.useRealTimers());
vi.mock("node:timers/promises", () => ({
  setTimeout: (ms, value, { signal } = {}) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", abort);
        resolve(value);
      }, ms);
      signal?.addEventListener("abort", abort, { once: true });
    }),
}));

it.each([0, 1, 3])(
  "uses one JSON generation endpoint for Xunke with %i references",
  (count) => {
    const r = buildModelRequest({ ...input, images: Array(count).fill(png) });
    expect(r.url).toBe("https://api.xunkecloud.cn/v1/images/generations");
    expect(r.options.headers.Authorization).toBe("Bearer private-test-key");
    expect(r.options.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(r.options.body)).toEqual({
      model: "nano-banana-2.1",
      prompt: input.prompt,
      image: Array(count).fill(png),
      aspect_ratio: "21:9",
      picType: "png",
    });
  },
);
it.each(["1K", "2K", "4K"])(
  "never rewrites model ID or invents resolution fields for %s",
  (resolution) => {
    const r = buildModelRequest({
      ...input,
      imageResolution: resolution,
      config: { ...input.config, modelId: "nano-banana-pro_2k" },
    });
    expect(JSON.parse(r.options.body).model).toBe("nano-banana-pro_2k");
    expect(JSON.parse(r.options.body)).not.toHaveProperty("size");
    expect(JSON.parse(r.options.body)).not.toHaveProperty("image_size");
  },
);
it("keeps Auto free of a square fallback and validates unsupported fixed ratios", () => {
  const r = buildModelRequest({ ...input, aspectRatio: "auto" });
  expect(JSON.parse(r.options.body)).not.toHaveProperty("aspect_ratio");
  expect(() => buildModelRequest({ ...input, size: "1024x4096" })).toThrow(
    "画幅比例",
  );
});
it("uses documented native tasks, honors explicit sync and full task URLs", () => {
  expect(
    buildModelRequest({
      ...input,
      config: {
        ...input.config,
        baseUrl: "https://token.yishangcloud.cn/v1/images/generations",
      },
    }).url,
  ).toBe("https://token.yishangcloud.cn/v1/images/generations");
  for (const baseUrl of [
    "https://token.yishangcloud.cn",
    "https://token.yishangcloud.cn/v1/images/task",
  ]) {
    const r = buildModelRequest({
      ...input,
      config: { ...input.config, baseUrl },
    });
    expect(r.url).toBe("https://token.yishangcloud.cn/v1/images/task");
  }
  expect(
    buildModelRequest({
      ...input,
      config: {
        ...input.config,
        baseUrl: "https://token.yishangcloud.cn",
        imagePath: "/images/generations",
      },
    }).url,
  ).toBe("https://token.yishangcloud.cn/v1/images/generations");
});
it("also handles GPT-Image JSON references but leaves other providers untouched", () => {
  const r = buildModelRequest({
    ...input,
    images: [png],
    config: { ...input.config, modelId: "gpt-image-2" },
  });
  expect(r.url).toContain("/images/generations");
  expect(JSON.parse(r.options.body).image).toEqual([png]);
  for (const baseUrl of [
    "https://other.example",
    "https://api.xunkecloud.cn.evil.example",
  ]) {
    const r = buildModelRequest({
      ...input,
      images: [png],
      config: { ...input.config, baseUrl },
    });
    expect(r.url).toContain("/images/edits");
    expect(r.options.body).toBeInstanceOf(FormData);
  }
});
it("preserves selected public URL and order without forwarding credentials to it", async () => {
  const source = "https://images.example/input.png?signature=private";
  const fetcher = vi.fn(async (url, options) => {
    if (url === source) {
      expect(options.headers.Authorization).toBeUndefined();
      return new Response(Buffer.from(png.split(",")[1], "base64"));
    }
    expect(JSON.parse(options.body).image).toEqual([source, png]);
    return json({ data: [{ url: "https://images.example/result.png" }] });
  });
  const r = await forwardModel(
    {
      ...input,
      images: [source, png],
      imageSourceUrls: ["https://wrong.example"],
    },
    fetcher,
  );
  expect(r.ok).toBe(true);
  expect(r.requestDetails).toContain("实际发送：2 张");
  expect(r.requestDetails).not.toContain("signature");
  expect(r.requestDetails).toContain("未定义独立清晰度参数");
});
it("posts once, waits beyond 60s, and handles submitted -> queued -> succeeded", async () => {
  vi.useFakeTimers();
  let count = 0;
  const fetcher = vi.fn(async (url, options) => {
    if (options.method === "POST") return task("submitted");
    expect(url).toBe("https://api.xunkecloud.cn/v1/images/task/img_task123");
    expect(options.body).toBeUndefined();
    expect(options.redirect).toBe("error");
    return ++count <= 31
      ? task(count < 3 ? "queued" : "processing", { progress: 35 })
      : task("succeeded", {
          data: [{ url: "https://images.example/result.png" }],
          progress: 100,
        });
  });
  const onProgress = vi.fn();
  const pending = forwardModel(input, fetcher, undefined, onProgress);
  await vi.advanceTimersByTimeAsync(65000);
  const r = await pending;
  expect(r.ok).toBe(true);
  expect(r.taskId).toBe("img_task123");
  expect(r.images).toEqual(["https://images.example/result.png"]);
  expect(r.providerDetail).toContain("任务状态：succeeded");
  expect(r.providerDetail).toContain("img_task123");
  expect(
    fetcher.mock.calls.filter(([, o]) => o.method === "POST"),
  ).toHaveLength(1);
  expect(onProgress).toHaveBeenCalledWith({
    stage: "queued",
    taskId: "img_task123",
  });
});
it.each(["failed", "unknown", "mismatch", "empty", "http", "network"])(
  "preserves task evidence on %s without paid retry",
  async (mode) => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async (_, o) => {
      if (o.method === "POST") return task("submitted");
      if (mode === "network") throw new TypeError("network");
      if (mode === "http") return new Response("{}", { status: 500 });
      if (mode === "mismatch")
        return task("succeeded", {
          id: "other",
          data: [{ url: "https://images.example/wrong.png" }],
        });
      return task(mode === "empty" ? "succeeded" : mode, {
        data: [],
        message: input.token,
      });
    });
    const pending = forwardModel(input, fetcher);
    await vi.advanceTimersByTimeAsync(2100);
    const r = await pending;
    expect(r.ok).toBe(false);
    expect(r.taskId).toBe("img_task123");
    expect(r.providerDetail).not.toContain(input.token);
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);
it("preserves task on cancellation and does not resubmit", async () => {
  vi.useFakeTimers();
  const control = new AbortController();
  const fetcher = vi.fn(async () => task("submitted"));
  const pending = forwardModel(input, fetcher, control.signal);
  await vi.advanceTimersByTimeAsync(1);
  control.abort();
  const r = await pending;
  expect(r.ok).toBe(false);
  expect(r.taskId).toBe("img_task123");
  expect(r.error).toContain("未重新提交");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rejects unsafe task IDs instead of polling a provider supplied URL", async () => {
  const fetcher = vi.fn(async () =>
    task("submitted", { id: "https://evil.example/task" }),
  );
  const r = await forwardModel(input, fetcher);
  expect(r.ok).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
