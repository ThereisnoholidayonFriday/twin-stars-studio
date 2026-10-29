import { describe, it, expect, vi, afterEach } from "vitest";
import {
  rememberModelTest,
  getModelTest,
  getModelKey,
  setModelKey,
  clearModelKey,
  modelRequest,
} from "./modelApi";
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
  vi.unstubAllGlobals();
  clearModelKey(model.id);
});
describe("model session", () => {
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
    expect(getModelTest({ ...model, category: "image" })).toBeUndefined();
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
