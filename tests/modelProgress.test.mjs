import { expect, it, vi } from "vitest";
import { modelProgressStream } from "../server/modelProgress.mjs";
import { desktopHandler, APP_URL, APP_ORIGIN } from "../desktop/protocol.mjs";
import { modelMiddleware } from "../server/modelBridge.mjs";
import { createServer } from "node:http";

it("desktop protocol streams provider events before the final response", async () => {
  let finish;
  const ready = new Promise((resolve) => {
    finish = resolve;
  });
  const callModel = vi.fn(async (input, fetcher, signal, report) => {
    report({ stage: "generating", percent: 31 });
    await ready;
    return { ok: true, images: ["/fixture.png"] };
  });
  const handler = desktopHandler(".", { callModel });
  const request = new Request(APP_URL + "api/studio/model", {
    method: "POST",
    headers: {
      origin: APP_ORIGIN,
      "content-type": "application/json",
      "x-studio-request": "model",
    },
    body: JSON.stringify({
      action: "image",
      streamProgress: true,
      token: "secret",
    }),
  });
  const response = await handler(request),
    reader = response.body.getReader();
  expect(response.headers.get("content-type")).toContain(
    "application/x-ndjson",
  );
  const first = new TextDecoder().decode((await reader.read()).value);
  expect(first).toContain('"percent":31');
  expect(first).not.toContain("secret");
  finish();
  const last = new TextDecoder().decode((await reader.read()).value);
  expect(JSON.parse(last).data.images).toEqual(["/fixture.png"]);
  expect((await reader.read()).done).toBe(true);
});
it("canceling a progress reader aborts the upstream request without resubmission", async () => {
  let signal;
  const call = vi.fn(async (_input, _fetcher, s, report) => {
    signal = s;
    report({ stage: "generating" });
    await new Promise((resolve) =>
      s.addEventListener("abort", resolve, { once: true }),
    );
    return { ok: false };
  });
  const reader = modelProgressStream({}, call).getReader();
  await reader.read();
  await reader.cancel();
  expect(signal.aborted).toBe(true);
  expect(call).toHaveBeenCalledTimes(1);
});
it("development middleware supports the same opt-in stream without altering upstream requests", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ data: [{ url: "https://example.com/fixture.png" }] }),
        { headers: { "content-type": "application/json" } },
      ),
  );
  const middleware = modelMiddleware(fetcher);
  const server = createServer((req, res) =>
    middleware(req, res, () => res.end()),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/studio/model`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-studio-request": "model",
        },
        body: JSON.stringify({
          action: "image",
          streamProgress: true,
          token: "test",
          prompt: "scene",
          config: {
            baseUrl: "https://example.com/v1",
            protocol: "openai",
            modelId: "image-model",
          },
        }),
      },
    );
    expect(response.headers.get("content-type")).toContain(
      "application/x-ndjson",
    );
    const frames = (await response.text()).trim().split("\n").map(JSON.parse);
    expect(
      frames.filter((f) => f.type === "progress").map((f) => f.progress.stage),
    ).toEqual(["preparing", "generating", "receiving"]);
    expect(frames.at(-1).data.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].body).not.toContain("streamProgress");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
