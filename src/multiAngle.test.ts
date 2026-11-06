import { afterEach, it, expect, vi } from "vitest";
import {
  angleBackReference,
  defaultAngle,
  multiAngleInstruction,
} from "./multiAngle";
import { requestCanvasModel } from "./canvasModel";
import type { Asset } from "./types";
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
afterEach(() => vi.unstubAllGlobals());
it("distinguishes physical camera projection, framing, pose lock and missing backside evidence", () => {
  const text = multiAngleInstruction(
    { ...defaultAngle, rotation: 180, tilt: 45, framing: "wide" },
    false,
  );
  expect(text).toContain("背面");
  expect(text).toContain("高机位俯视 45°");
  expect(text).toContain("35%–55%");
  expect(text).toContain("锁定人物当前动作");
  expect(text).toContain("未提供背面参考");
  const unlocked = multiAngleInstruction(
    { ...defaultAngle, mode: "subject", lockPose: false },
    true,
  );
  expect(unlocked).toContain("主体模式");
  expect(unlocked).toContain("动作锁定已关闭");
  expect(unlocked).toContain("同一产品的另一面");
});
it("sends actual front and backside reference bytes with their roles in one image request", async () => {
  const reference = { id: "back", name: "产品背面", url: png } as Asset;
  const refs = [
    { url: png, name: "正面", role: "source" },
    ...angleBackReference({ ...defaultAngle, backReference: reference }),
  ];
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ data: { ok: true, images: [png], elapsedMs: 1 } }),
      ),
  );
  vi.stubGlobal("fetch", fetcher);
  const result = await requestCanvasModel(
    {
      operation: "angle",
      prompt: "保持结构",
      params: { ...defaultAngle, rotation: 180 },
      references: refs,
      model: {
        id: "image",
        name: "image",
        provider: "test",
        baseUrl: "https://example.test",
        modelId: "test",
        protocol: "openai",
        category: "image",
        capabilities: ["image", "edit"],
        status: "unverified",
        concurrency: 1,
      },
    },
    new AbortController().signal,
  );
  expect(result.ok).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const body = JSON.parse(
    (fetcher.mock.calls as unknown as [string, RequestInit][])[0][1]
      .body as string,
  );
  expect(body.images).toHaveLength(2);
  expect(body.prompt).toContain("图2：同一产品的背面参考图");
  expect(body.prompt).toContain("背面");
  expect(body.prompt).toContain("锁定人物当前动作");
});
