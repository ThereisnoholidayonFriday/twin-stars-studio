import { afterEach, expect, it, vi } from "vitest";
import type { ModelConfig } from "./types";
const model: ModelConfig = {
  id: "qa",
  name: "QA",
  baseUrl: "https://example.invalid/v1",
  modelId: "test",
  provider: "test",
  status: "unverified",
  capabilities: ["text"],
  concurrency: 1,
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
function vault() {
  let entries: { id: string; baseUrl: string; key: string }[] = [];
  const bridge = {
    list: vi.fn(async () => ({ ok: true, entries: structuredClone(entries) })),
    save: vi.fn(async (value: (typeof entries)[number]) => {
      entries = [...entries.filter((e) => e.id !== value.id), value];
      return { ok: true };
    }),
    remove: vi.fn(async (id: string) => {
      entries = entries.filter((e) => e.id !== id);
      return { ok: true };
    }),
  };
  vi.stubGlobal("window", { studioDesktop: { credentials: bridge } });
  return bridge;
}
it("restores keys across renderer reloads and binds them to the saved destination", async () => {
  vault();
  let api = await import("./modelApi");
  await api.saveModelKey(model, "saved-key");
  vi.resetModules();
  api = await import("./modelApi");
  await api.restoreModelKeys();
  expect(api.getModelKey(model)).toBe("saved-key");
  expect(
    api.getModelKey({ ...model, baseUrl: "https://other.invalid/v1" }),
  ).toBe("");
  expect(JSON.stringify(model)).not.toContain("saved-key");
  await api.removeSavedModelKey(model.id);
  vi.resetModules();
  api = await import("./modelApi");
  await api.restoreModelKeys();
  expect(api.getModelKey(model)).toBe("");
});
it("keeps the prior memory credential if disk saving fails", async () => {
  const bridge = vault(),
    api = await import("./modelApi");
  await api.saveModelKey(model, "old");
  bridge.save.mockResolvedValueOnce({ ok: false });
  await expect(api.saveModelKey(model, "new")).rejects.toThrow();
  expect(api.getModelKey(model)).toBe("old");
});
it("waits for stored keys before the first model request", async () => {
  vault();
  let api = await import("./modelApi");
  await api.saveModelKey(model, "auto-key");
  vi.resetModules();
  api = await import("./modelApi");
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ data: { ok: true, text: "ok" } })),
  );
  vi.stubGlobal("fetch", fetcher);
  await api.modelRequest(model, "test");
  expect(
    JSON.parse(
      (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
        .body as string,
    ).token,
  ).toBe("auto-key");
});
