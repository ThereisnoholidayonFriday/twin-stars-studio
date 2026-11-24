import { expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readChatStream, transportFailure } from "../server/modelStream.mjs";
import { modelServiceError } from "../server/modelServiceError.mjs";
const require = createRequire(import.meta.url);
const { providerQueue } = require("../desktop/provider-queue.cjs");
const { installTrayLifecycle } = require("../desktop/tray-lifecycle.cjs");
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");

it("closing hides the window without stopping work; explicit quit can be cancelled", async () => {
  const app = new EventEmitter(),
    window = new EventEmitter();
  let hidden = false,
    stopped = 0,
    closing = false,
    choice = 0,
    quit = 0;
  Object.assign(window, {
    hide: () => {
      hidden = true;
    },
    show: () => {
      hidden = false;
    },
    focus() {},
    isMinimized: () => false,
  });
  app.quit = () => {
    quit++;
  };
  class Tray extends EventEmitter {
    setToolTip() {}
    setContextMenu() {}
    displayBalloon() {}
    destroy() {}
  }
  const lifecycle = installTrayLifecycle({
    app,
    window,
    Tray,
    Menu: { buildFromTemplate: (x) => x },
    service: {
      runner: { count: () => 1 },
      close: async () => {
        stopped++;
      },
    },
    dialog: { showMessageBox: async () => ({ response: choice }) },
    isClosing: () => closing,
    setClosing: (v) => {
      closing = v;
    },
  });
  let prevented = false;
  window.emit("close", {
    preventDefault: () => {
      prevented = true;
    },
  });
  expect(prevented && hidden).toBe(true);
  expect(stopped).toBe(0);
  lifecycle.show();
  expect(hidden).toBe(false);
  await lifecycle.quit();
  expect(stopped).toBe(0);
  expect(quit).toBe(0);
  choice = 1;
  await lifecycle.quit();
  expect(stopped).toBe(1);
  expect(quit).toBe(1);
});
it("provider account queue serializes different model configs and honours cancelled waiters", async () => {
  const a = providerQueue("test-shared-account"),
    b = providerQueue("test-shared-account");
  const release = await a.wait();
  const abort = new AbortController();
  const cancelled = b.wait(abort.signal);
  abort.abort(new Error("cancelled"));
  await expect(cancelled).rejects.toThrow("cancelled");
  let entered = false;
  const next = b.wait().then((release) => {
    entered = true;
    release();
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(entered).toBe(false);
  release();
  await next;
  expect(entered).toBe(true);
});
it("429 captures only safe limit headers and Retry-After", async () => {
  const error = await modelServiceError(
    new Response('{"error":{"code":"rate_limit"}}', {
      status: 429,
      headers: {
        "retry-after": "2",
        "x-ratelimit-remaining-tokens": "0",
        "x-ratelimit-limit-requests": "secret key",
        authorization: "secret",
      },
    }),
    {},
  );
  expect(error.retryAfterMs).toBe(2000);
  expect(error.rateLimits).toEqual({ "x-ratelimit-remaining-tokens": "0" });
  expect(error.category).toBe("rate_limit");
  expect(error.message).not.toContain("secret");
});
it("reads split UTF-8 SSE chunks, ignores reasoning text, and preserves finish and usage", async () => {
  const wire =
    'data: {"choices":[{"delta":{"reasoning_content":"private"}}]}\n\ndata: {"choices":[{"delta":{"content":"中文正文"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":9}}\n\ndata: [DONE]\n\n';
  const bytes = new TextEncoder().encode(wire);
  let offset = 0;
  const events = [];
  const response = new Response(
    new ReadableStream({
      pull(c) {
        if (offset >= bytes.length) {
          c.close();
          return;
        }
        c.enqueue(bytes.slice(offset, (offset += 7)));
      },
    }),
  );
  const result = await readChatStream(response, {
    onProgress: (e) => events.push(e),
  });
  expect(result.choices[0].message.content).toBe("中文正文");
  expect(result.usage.total_tokens).toBe(9);
  expect(events.at(-1).outputCharacters).toBe(4);
});
it("does not accept an unfinished stream or mislabel socket errors as certificate errors", async () => {
  await expect(
    readChatStream(
      new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n'),
    ),
  ).rejects.toThrow("未收到完成标记");
  expect(transportFailure({ cause: { code: "UND_ERR_SOCKET" } }).category).toBe(
    "connection_reset",
  );
  expect(
    transportFailure({ cause: { code: "CERT_HAS_EXPIRED" } }).category,
  ).toBe("certificate");
});
it("viewing another session during a running task does not lock, lose files or move task messages", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-interaction-")),
    f = await fixture();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let entered;
  const ready = new Promise((resolve) => {
    entered = resolve;
  });
  const models = {
    ...f.models,
    async invoke(request) {
      entered();
      await gate;
      return f.models.invoke(request);
    },
  };
  const service = createWorkflowService({ profile: root, ...f, models });
  try {
    await service.call("settings.save", settings);
    const p = await service.call("project.create", { name: "运行项目" });
    const call = (action, input = {}) =>
      service.call(action, { projectId: p.id, ...input });
    const original = p.activeSessionId;
    await call("session.create", { name: "另一会话" });
    const other = (await call("project.get")).activeSessionId;
    await call("files.import", {
      role: "product",
      files: [{ name: "产品.png", data: f.bytes.toString("base64") }],
    });
    await call("task.message", { sessionId: original, text: "你好" });
    await ready;
    const view = await call("project.get", { sessionId: other });
    expect(view.busy).toBe(true);
    expect(view.files.length).toBeGreaterThan(0);
    expect(view.activeSessionId).toBe(other);
    const selected = await call("session.select", { sessionId: other });
    expect(selected.busy).toBe(true);
    expect((await call("project.get")).activeSessionId).toBe(original);
    release();
    await service.runner.idle(p.id);
    const done = await call("project.get");
    expect(done.run.state).not.toBe("paused");
    expect(
      done.sessions
        .find((s) => s.id === original)
        .messages.some((m) => m.role !== "user"),
    ).toBe(true);
    expect(done.sessions.find((s) => s.id === other).messages).toHaveLength(0);
    expect(done.run.execution.finishedAt).toBeTruthy();
  } finally {
    release();
    await service.close();
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-interaction-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});

it("shares a platform queue across model service instances and waits after 429 without replaying", async () => {
  vi.useFakeTimers();
  try {
  const { createStudioModels } = require("../desktop/studio-models.cjs");
  const config = (id) => ({
    id,
    baseUrl: "https://queue-fixture.invalid/v1",
    modelId: id,
    concurrency: 8,
  });
  const credentials = {
    list: async () =>
      ["a", "b"].map((id) => ({
        id,
        baseUrl: config(id).baseUrl,
        key: "offline-fixture-token",
      })),
  };
  let calls = 0;
  const forward = async () => {
    calls++;
    return calls === 1
      ? {
          ok: false,
          httpStatus: 429,
          errorCategory: "rate_limit",
          error: "HTTP 429",
          retryAfterMs: 250,
        }
      : { ok: true, text: "done" };
  };
  const first = createStudioModels(credentials, forward),
    second = createStudioModels(credentials, forward);
  await expect(
    first.call(config("a"), "chat", {}, undefined, undefined, {
      platformQueue: true,
      rateLimitRetries: 0,
    }),
  ).rejects.toThrow("HTTP 429");
  const start = Date.now();
  const reply = second.call(config("b"), "chat", {}, undefined, undefined, {
    platformQueue: true,
  });
  await vi.advanceTimersByTimeAsync(899999);
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(2);
  expect((await reply).text).toBe("done");
  expect(Date.now() - start).toBeGreaterThanOrEqual(900000);
  expect(calls).toBe(2);
  } finally { vi.useRealTimers(); }
});

it("sends edited scene, layout and shared style alongside the preserved original prompt", async () => {
  const { productionPrompt } = await import("../server/productionPrompt.mjs");
  const value = productionPrompt(
    {
      prompt: "原始方案",
      scene: "修改后的房间",
      subject: "靠左",
      composition: "三分构图",
      width: 1464,
      height: 600,
      language: "de-DE",
      copy: "",
    },
    "整套自然光",
  );
  expect(value).toContain("场景：修改后的房间");
  expect(value).toContain("主体位置：靠左");
  expect(value).toContain("构图：三分构图");
  expect(value).toContain("整套自然光");
  expect(value).toContain("1464 × 600");
  expect(value).toContain("原始方案");
});
