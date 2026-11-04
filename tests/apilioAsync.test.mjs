import { afterEach, it, expect, vi } from "vitest";
import { forwardModel } from "../server/modelBridge.mjs";
const input = {
  action: "image",
  token: "private-test-key",
  prompt: "private prompt",
  images: [],
  size: "2048x880",
  imageResolution: "2K",
  config: {
    baseUrl: "https://api.apilio.ai",
    modelId: "gemini-nano-banana-2.1-4k",
    protocol: "openai",
  },
};
const json = (data) =>
  new Response(JSON.stringify(data), {
    headers: { "x-request-id": "request-test" },
  });
const task = (status, extra = {}) =>
  json({ code: "success", data: { task_id: "task-123", status, ...extra } });
afterEach(() => vi.useRealTimers());

// Mock only the timer dependency; never contact a real or paid image service.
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

it("submits once, waits beyond 60 seconds and unwraps documented SUCCESS data", async () => {
  vi.useFakeTimers();
  let polls = 0;
  const fetcher = vi.fn(async (url, options) => {
    if (options.method === "POST") return json({ task_id: "task-123" });
    expect(url).toBe("https://api.apilio.ai/v1/images/tasks/task-123");
    expect(options.body).toBeUndefined();
    expect(options.redirect).toBe("error");
    return ++polls <= 31
      ? task(
          polls === 1 ? "NOT_START" : polls === 2 ? "SUBMITTED" : "IN_PROGRESS",
          { progress: "42%" },
        )
      : task("SUCCESS", {
          data: { data: [{ url: "https://images.example/result.png" }] },
        });
  });
  const progress = vi.fn();
  const pending = forwardModel(input, fetcher, undefined, progress);
  await vi.advanceTimersByTimeAsync(65000);
  const result = await pending;
  expect(result.ok).toBe(true);
  expect(result.images).toEqual(["https://images.example/result.png"]);
  expect(result.taskId).toBe("task-123");
  expect(result.providerDetail).toContain("HTTP 200");
  expect(result.providerDetail).toContain("SUCCESS");
  expect(result.requestDetails).toContain("async=true");
  expect(
    fetcher.mock.calls.filter(([, o]) => o.method === "POST"),
  ).toHaveLength(1);
  expect(progress).toHaveBeenCalledWith({
    stage: "generating",
    taskId: "task-123",
    percent: 42,
  });
});

it.each(["FAILURE", "OTHER", "MISMATCH", "EMPTY", "HTTP", "NETWORK"])(
  "preserves submitted task evidence for %s without another POST",
  async (mode) => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async (_, options) => {
      if (options.method === "POST") return json({ task_id: "task-123" });
      if (mode === "NETWORK") throw new TypeError("network");
      if (mode === "HTTP") return new Response("{}", { status: 503 });
      if (mode === "MISMATCH")
        return task("SUCCESS", {
          task_id: "different",
          data: { data: [{ url: "https://images.example/wrong.png" }] },
        });
      if (mode === "EMPTY") return task("SUCCESS", { data: { data: [] } });
      return task(mode, {
        fail_reason: `provider failure ${input.token} ${input.prompt}`,
      });
    });
    const pending = forwardModel(input, fetcher);
    await vi.advanceTimersByTimeAsync(2500);
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.taskId).toBe("task-123");
    expect(result.providerDetail).toContain("task-123");
    expect(result.providerDetail).not.toContain(input.token);
    expect(result.providerDetail).not.toContain(input.prompt);
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);

it("stops polling on explicit cancellation without cancelling or resubmitting upstream", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const fetcher = vi.fn(async () => json({ task_id: "task-123" }));
  const pending = forwardModel(input, fetcher, controller.signal);
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  const result = await pending;
  expect(result.ok).toBe(false);
  expect(result.taskId).toBe("task-123");
  expect(result.error).toContain("已停止等待");
  await vi.advanceTimersByTimeAsync(120000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  {},
  { task_id: "../../elsewhere" },
  { error: { message: "unavailable" } },
])("never polls or resubmits an invalid submission", async (body) => {
  const fetcher = vi.fn(async () => json(body));
  const result = await forwardModel(input, fetcher);
  expect(result.ok).toBe(false);
  expect(result.providerDetail).toContain("返回结构");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
