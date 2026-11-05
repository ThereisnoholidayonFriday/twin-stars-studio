import { expect, it, vi } from "vitest";
import { readModelResponse } from "./modelApi";
import {
  getGenerationProgress,
  parseGenerationProgress,
  setGenerationProgress,
  subscribeGenerationProgress,
} from "./generationProgress";
it("updates only the subscribed generation and deduplicates identical progress", () => {
  const a = vi.fn(),
    b = vi.fn(),
    stopA = subscribeGenerationProgress("a", a),
    stopB = subscribeGenerationProgress("b", b);
  setGenerationProgress("a", { stage: "generating", percent: 36 });
  setGenerationProgress("a", { stage: "generating", percent: 36 });
  expect(a).toHaveBeenCalledTimes(1);
  expect(b).not.toHaveBeenCalled();
  expect(getGenerationProgress("a")?.percent).toBe(36);
  setGenerationProgress("a");
  expect(a).toHaveBeenCalledTimes(2);
  expect(getGenerationProgress("a")).toBeUndefined();
  stopA();
  stopB();
});
it("never invents percentages for missing, invalid, or out of range provider data", () => {
  for (const percent of [undefined, null, "40", NaN, Infinity, -1, 101])
    expect(parseGenerationProgress({ stage: "generating", percent })).toEqual({
      stage: "generating",
    });
  expect(parseGenerationProgress({ stage: "generating", percent: 40 })).toEqual(
    { stage: "generating", percent: 40 },
  );
  expect(
    parseGenerationProgress({ stage: "unknown", percent: 40 }),
  ).toBeUndefined();
});
it("reads split UTF-8 NDJSON frames and keeps final results separate from progress", async () => {
  const encoder = new TextEncoder(),
    data = { ok: true, text: "中文结果", images: ["/result.png"] };
  const bytes = encoder.encode(
    JSON.stringify({
      type: "progress",
      progress: { stage: "generating", percent: 43 },
    }) +
      "\n" +
      JSON.stringify({ type: "result", data }),
  );
  const stream = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 2)
        c.enqueue(bytes.slice(i, i + 2));
      c.close();
    },
  });
  const report = vi.fn();
  const result = await readModelResponse(
    new Response(stream, {
      headers: { "content-type": "application/x-ndjson" },
    }),
    report,
  );
  expect(report).toHaveBeenCalledWith({ stage: "generating", percent: 43 });
  expect(result.data).toEqual(data);
});
it("retains JSON compatibility and rejects disconnected or malformed streams", async () => {
  expect(
    await readModelResponse(
      new Response(JSON.stringify({ data: { ok: true } })),
    ),
  ).toEqual({ data: { ok: true } });
  await expect(
    readModelResponse(
      new Response('{"type":"progress","progress":{"stage":"generating"}}\n', {
        headers: { "content-type": "application/x-ndjson" },
      }),
    ),
  ).rejects.toThrow("未收到最终结果");
  await expect(
    readModelResponse(
      new Response("broken\n", {
        headers: { "content-type": "application/x-ndjson" },
      }),
    ),
  ).rejects.toThrow();
});
