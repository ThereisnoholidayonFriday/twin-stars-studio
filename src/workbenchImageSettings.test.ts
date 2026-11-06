import { afterEach, expect, it, vi } from "vitest";
import {
  workbenchImageSettings,
  workbenchImageSize,
  imageRatios,
} from "./workbenchImageSettings";
import { requestWorkbenchModel } from "./workbenchModel";
import type { ModelConfig } from "./types";
const model: ModelConfig = {
  id: "settings-image",
  name: "创作师",
  provider: "test",
  modelId: "image",
  baseUrl: "http://localhost/v1",
  category: "image",
  capabilities: ["image", "edit"],
  status: "unverified",
  concurrency: 1,
};
afterEach(() => vi.unstubAllGlobals());
it("preserves Auto and forwards it without fixed size while retaining resolution", async () => {
  const settings = workbenchImageSettings({
    enabled: true,
    ratio: "auto",
    resolution: "4K",
  });
  expect(
    workbenchImageSettings(JSON.parse(JSON.stringify(settings))).ratio,
  ).toBe("auto");
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          data: {
            ok: true,
            images: ["data:image/png;base64,result"],
            elapsedMs: 1,
          },
        }),
      ),
  );
  vi.stubGlobal("fetch", fetcher);
  await requestWorkbenchModel(
    model,
    "画一幅风景",
    [],
    new AbortController().signal,
    [],
    [],
    undefined,
    undefined,
    settings,
  );
  const payload = JSON.parse(
    String(
      (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1].body,
    ),
  );
  expect(payload).toMatchObject({ aspectRatio: "auto", imageResolution: "4K" });
  expect(payload).not.toHaveProperty("size");
  expect(payload.prompt).toContain("自动决定合适的画幅比例");
});
it.each(["1K", "2K", "4K"] as const)(
  "sends %s and all selected ratios without losing orientation",
  (resolution) => {
    for (const ratio of imageRatios) {
      if (ratio === "auto") {
        expect(
          workbenchImageSize(workbenchImageSettings({ ratio, resolution })),
        ).toBeUndefined();
        continue;
      }
      const [w, h] = workbenchImageSize(
        workbenchImageSettings({ ratio, resolution }),
      )!
        .split("x")
        .map(Number);
      const [rw, rh] = ratio.split(":").map(Number);
      expect(Math.max(w, h)).toBe(
        { "1K": 1024, "2K": 2048, "4K": 4096 }[resolution],
      );
      expect(Math.abs(w / h / (rw / rh) - 1)).toBeLessThan(0.02);
    }
  },
);
it.each([1, 2, 3, 4] as const)(
  "submits exactly %i individual requests with selected output fields and references",
  async (count) => {
    let calls = 0;
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              ok: true,
              images: [`data:image/png;base64,result${++calls}`],
              elapsedMs: 10,
            },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    const reference = {
      id: "source",
      name: "原图",
      url: "data:image/png;base64,source",
      width: 2,
      height: 2,
      version: 1,
      status: "source" as const,
      origin: "import" as const,
      createdAt: "2026-11-04",
    };
    const reply = await requestWorkbenchModel(
      model,
      "修改背景",
      [],
      new AbortController().signal,
      [reference],
      [],
      undefined,
      undefined,
      workbenchImageSettings({
        enabled: true,
        ratio: "16:9",
        resolution: "4K",
        count,
      }),
    );
    expect(reply.delivery).toBe("complete");
    expect(reply.assets).toHaveLength(count);
    expect(fetcher).toHaveBeenCalledTimes(count);
    for (const call of fetcher.mock.calls as unknown as [
      string,
      RequestInit,
    ][]) {
      expect(JSON.parse(String(call[1].body))).toMatchObject({
        action: "image",
        size: "4096x2304",
        imageResolution: "4K",
        images: [reference.url],
      });
    }
    expect(reply.assets.every((a) => a.parentId === "source")).toBe(true);
  },
);
it.each(["failure", "cancel", "duplicate"])(
  "preserves completed images and stops the batch on %s",
  async (problem) => {
    const controller = new AbortController();
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls++;
      if (problem === "cancel") controller.abort();
      return new Response(
        JSON.stringify({
          data:
            calls === 2 && problem === "failure"
              ? { ok: false, error: "HTTP 503" }
              : {
                  ok: true,
                  images: ["data:image/png;base64,one"],
                  elapsedMs: 10,
                },
        }),
      );
    });
    vi.stubGlobal("fetch", fetcher);
    const result = await requestWorkbenchModel(
      model,
      "白色背景",
      [],
      controller.signal,
      [],
      [],
      undefined,
      undefined,
      workbenchImageSettings({ enabled: true, count: 4 }),
    );
    expect(result.delivery).toBe("failed");
    expect(result.assets).toHaveLength(1);
    expect(result.text).toContain("已保留 1 张");
    expect(calls).toBe(problem === "cancel" ? 1 : 2);
  },
);
