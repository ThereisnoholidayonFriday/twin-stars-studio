import { expect, it, vi } from "vitest";
// @ts-expect-error JavaScript bridge boundary.
import { buildModelRequest, forwardModel } from "../server/modelBridge.mjs";
// @ts-expect-error JavaScript adapter boundary.
import { runEvolinkImage } from "../server/evolinkImages.mjs";
const input = {
  action: "image",
  config: {
    baseUrl: "https://api.evolink.ai/v1",
    modelId: "gemini-nano-banana-2.1",
    protocol: "openai",
    imageAdapter: "evolink-gemini",
    timeoutSeconds: 30,
  },
  token: "fixture-key",
  prompt: "a blue room",
  size: "2048x1152",
  imageResolution: "2K",
};
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
const json = (data: unknown) =>
  new Response(JSON.stringify(data), {
    headers: { "content-type": "application/json" },
  });
const read = (r: Response) => r.json();
it("reports actual task progress, including absent percentages, while submitting only once", async () => {
  const updates = vi.fn();
  const tasks = [
    { id: "progress-task", status: "pending", progress: 0 },
    { id: "progress-task", status: "processing", progress: 47 },
    { id: "progress-task", status: "processing" },
    {
      id: "progress-task",
      status: "completed",
      progress: 100,
      results: ["https://example.com/result.png"],
    },
  ];
  const fetcher = vi.fn(async () => json(tasks.shift()));
  await runEvolinkImage(
    input,
    buildModelRequest(input),
    fetcher,
    new AbortController().signal,
    read,
    0,
    updates,
  );
  expect(updates.mock.calls.map(([p]) => p)).toEqual([
    { stage: "queued", percent: 0, taskId: "progress-task" },
    { stage: "generating", percent: 47, taskId: "progress-task" },
    { stage: "generating", taskId: "progress-task" },
    { stage: "receiving", taskId: "progress-task" },
  ]);
  expect(fetcher.mock.calls).toHaveLength(4);
});
const run = (
  data: typeof input,
  fetcher: unknown,
  signal = new AbortController().signal,
) => runEvolinkImage(data, buildModelRequest(data), fetcher, signal, read, 0);
it("maps Banana native size/quality and GPT resolution separately", () => {
  const request = buildModelRequest(input);
  expect(request.url).toBe("https://api.evolink.ai/v1/images/generations");
  expect(JSON.parse(request.options.body)).toEqual({
    model: input.config.modelId,
    prompt: input.prompt,
    n: 1,
    size: "16:9",
    quality: "2K",
  });
  const gpt = {
    ...input,
    config: {
      ...input.config,
      imageAdapter: "evolink-gpt",
      modelId: "gpt-image-2",
    },
    imageResolution: "4K",
  };
  expect(JSON.parse(buildModelRequest(gpt).options.body)).toMatchObject({
    size: "16:9",
    resolution: "4K",
    n: 1,
  });
  expect(
    JSON.parse(
      buildModelRequest({
        ...gpt,
        imageResolution: undefined,
        size: "2400x1600",
      }).options.body,
    ).size,
  ).toBe("2400x1600");
});
it("rejects wrong host/protocol before any request", () => {
  expect(() =>
    buildModelRequest({
      ...input,
      config: { ...input.config, baseUrl: "https://other.test/v1" },
    }),
  ).toThrow("官方");
  expect(() =>
    buildModelRequest({
      ...input,
      config: { ...input.config, protocol: "gemini" },
    }),
  ).toThrow("OpenAI");
});
it("uploads original reference bytes to the provider then submits once and polls GET", async () => {
  const calls: { url: string; options: RequestInit }[] = [];
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    calls.push({ url, options });
    return json(
      calls.length === 1
        ? { data: { file_url: "https://files.evolink.ai/ref.png" } }
        : calls.length === 2
          ? { id: "task_1", status: "pending" }
          : calls.length === 3
            ? { id: "task_1", status: "processing" }
            : {
                id: "task_1",
                status: "completed",
                results: ["https://cdn.test/result.png"],
              },
    );
  });
  expect(
    await run({ ...input, images: [png] } as typeof input, fetcher),
  ).toEqual({ images: ["https://cdn.test/result.png"], taskId: "task_1" });
  expect(calls[0].url).toBe(
    "https://files-api.evolink.ai/api/v1/files/upload/stream",
  );
  const file = (calls[0].options.body as FormData).get("file") as File;
  expect(Buffer.from(await file.arrayBuffer())).toEqual(
    Buffer.from(png.split(",")[1], "base64"),
  );
  expect(JSON.parse(calls[1].options.body as string).image_urls).toEqual([
    "https://files.evolink.ai/ref.png",
  ]);
  expect(calls.slice(2).map((c) => c.options.method)).toEqual(["GET", "GET"]);
  expect(
    calls.filter((c) => c.url.endsWith("/images/generations")),
  ).toHaveLength(1);
  expect(calls.every((c) => c.options.redirect === "error")).toBe(true);
});
it.each(["failed", "unexpected"])(
  "does not retry paid submission for %s task",
  async (status) => {
    const fetcher = vi.fn(async () => json({ id: "task_2", status }));
    await expect(run(input, fetcher)).rejects.toMatchObject({
      taskId: "task_2",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("abort retains task identity and never resubmits", async () => {
  const controller = new AbortController();
  const fetcher = vi.fn(async () => {
    controller.abort();
    return json({ id: "task_3", status: "pending" });
  });
  await expect(run(input, fetcher, controller.signal)).rejects.toMatchObject({
    taskId: "task_3",
    status: 408,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rejects bad uploads before generation and mismatched polling ids", async () => {
  const badUpload = vi.fn(async () =>
    json({ file_url: "http://evil.test/ref.png" }),
  );
  await expect(
    run({ ...input, images: [png] } as typeof input, badUpload),
  ).rejects.toThrow("地址");
  expect(badUpload).toHaveBeenCalledTimes(1);
  const mismatch = vi
    .fn()
    .mockResolvedValueOnce(json({ id: "task_4", status: "pending" }))
    .mockResolvedValueOnce(
      json({
        id: "different",
        status: "completed",
        results: ["https://cdn.test/a.png"],
      }),
    );
  await expect(run(input, mismatch)).rejects.toThrow("不匹配");
});
it("normalizes the completed async task at the bridge boundary", async () => {
  const fetcher = vi.fn(async () =>
    json({
      id: "task_final",
      status: "completed",
      results: ["https://cdn.test/out.png"],
    }),
  );
  const result = await forwardModel(input, fetcher);
  expect(result).toMatchObject({
    ok: true,
    taskId: "task_final",
    images: ["https://cdn.test/out.png"],
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
