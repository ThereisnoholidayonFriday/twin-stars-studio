import { describe, it, expect, vi, afterEach } from "vitest";
import {
  rememberModelTest,
  getModelTest,
  getModelKey,
  setModelKey,
  clearModelKey,
  modelRequest,
  modelIsImage,
} from "./modelApi";
import { modelCapabilityStatus } from "./modelCapabilities";
import type { ModelConfig } from "./types";
const model: ModelConfig = {
  id: "qa",
  name: "QA",
  provider: "test",
  baseUrl: "https://example.com/v1",
  modelId: "text",
  capabilities: ["text"],
  status: "unverified",
  concurrency: 1,
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearModelKey(model.id);
});
describe("model session", () => {
  it("routes a multi-capability model by action and sends native masks separately", async () => {
    const multi: ModelConfig = { ...model, category: "image", capabilities: ["text", "vision", "image", "edit", "mask"] };
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: { ok: true, text: "hello", images: ["result"], elapsedMs: 1 } })));
    vi.stubGlobal("fetch", fetcher);
    expect(modelIsImage(multi)).toBe(true);
    await modelRequest(multi, "chat", { token: "test", messages: [{ role: "user", content: "hello" }] });
    await modelRequest(multi, "image", { token: "test", prompt: "edit", images: ["source"], mask: "alpha-mask" });
    const bodies = fetcher.mock.calls.map(call => JSON.parse((call as unknown as [string, RequestInit])[1].body as string));
    expect(bodies[0].action).toBe("chat");
    expect(bodies[1]).toMatchObject({ action: "image", images: ["source"], mask: "alpha-mask" });
    expect(modelCapabilityStatus(multi, "text")).toBe("unverified");
  });
  it("rejects missing task capabilities before making a call and keeps connection tests independent", async () => {
    const image = { ...model, category: "image" as const, capabilities: ["image"] };
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: { ok: true, connectionOnly: true, elapsedMs: 1 } })));
    vi.stubGlobal("fetch", fetcher);
    expect((await modelRequest(image, "chat", { token: "test" })).ok).toBe(false);
    expect((await modelRequest(image, "image", { token: "test", images: ["source"] })).ok).toBe(false);
    expect((await modelRequest(model, "chat", { token: "test", messages: [{ role: "user", content: "read", images: ["source"] }] })).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    const result = await modelRequest(image, "connection", { token: "test" });
    expect(result.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();
    rememberModelTest(image, "test", result);
    expect(modelCapabilityStatus(image, "image")).toBe("unverified");
  });
  it("ignores legacy timeouts, waits for a late result, and preserves manual cancellation", async () => {
    vi.useFakeTimers();
    let finish!: (response: Response) => void;
    const controller = new AbortController();
    const fetcher = vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          finish = resolve;
          options.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Stopped", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const pending = modelRequest({ ...model, timeoutSeconds: 60 }, "chat", {
      token: "test",
      signal: controller.signal,
    });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetcher.mock.calls[0][1].signal).toBe(controller.signal);
    expect(controller.signal.aborted).toBe(false);
    finish(
      new Response(JSON.stringify({ data: { ok: true, text: "late result" } })),
    );
    expect((await pending).text).toBe("late result");
    const cancelled = modelRequest(model, "chat", {
      token: "test",
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    controller.abort();
    expect((await cancelled).error).toContain("已停止");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("retains a test only for the same configuration and credential in memory", () => {
    setModelKey(model, "key");
    const result = {
      ok: true,
      elapsedMs: 12,
      checkedAt: new Date().toISOString(),
    };
    rememberModelTest(model, "key", result);
    expect(getModelTest(model)).toEqual(result);
    expect(getModelTest({ ...model, modelId: "different" })).toBeUndefined();
    expect(getModelTest({ ...model, category: "image" })).toEqual(result);
    expect(getModelTest({ ...model, capabilities: ["image"] })).toBeUndefined();
    setModelKey(model, "new-key");
    expect(getModelTest(model)).toBeUndefined();
  });
  it("keeps credentials outside config and binds them to the destination", () => {
    setModelKey(model, "test-secret");
    expect(getModelKey(model)).toBe("test-secret");
    expect(JSON.stringify(model)).not.toContain("test-secret");
    expect(getModelKey({ ...model, baseUrl: "https://other.example/v1" })).toBe(
      "",
    );
    clearModelKey(model.id);
    expect(getModelKey(model)).toBe("");
  });
  it("sends chat through the local bridge and surfaces failures", async () => {
    setModelKey(model, "test-secret");
    const fetcher = vi.fn(
      async (_url: string, _options?: RequestInit) =>
        new Response(
          JSON.stringify({ data: { ok: true, text: "hello", elapsedMs: 10 } }),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(
      (
        await modelRequest(model, "chat", {
          messages: [{ role: "user", content: "hi" }],
        })
      ).text,
    ).toBe("hello");
    expect(fetcher.mock.calls[0][0]).toBe("/api/studio/model");
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(JSON.stringify({ error: "bridge failed" }), {
          status: 502,
        }),
    );
    expect((await modelRequest(model, "test")).error).toBe("bridge failed");
  });
});
