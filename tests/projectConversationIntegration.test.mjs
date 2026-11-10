import { it, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { createStudioServices } from "../desktop/studio-services.cjs";
import { createAgentProcess } from "../desktop/agent-process.cjs";
const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
it("executes and recovers ordinary tasks in the real Agent process with durable events and a frozen rules snapshot", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "studio-conversation-integration-"),
  );
  cleanups.push(() => fs.rm(root, { recursive: true, force: true }));
  let calls = 0,
    body;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    body = JSON.parse(raw);
    calls++;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { content: "实际测试结果" } }],
        usage: { total_tokens: 12 },
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  cleanups.push(() => new Promise((r) => server.close(r)));
  const config = {
    id: "m",
    name: "隔离模型",
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    modelId: "fixture",
    status: "ready",
    apiFormat: "openai",
    capabilities: ["chat"],
  };
  const services = createStudioServices({
    profile: root,
    folders: {},
    web: {},
    credentials: { list: async () => [] },
    notify: () => {},
    runnerFactory: (options) =>
      createAgentProcess({
        ...options,
        spawn: () =>
          fork(path.resolve("desktop/agent-worker.cjs"), [], {
            stdio: ["ignore", "ignore", "ignore", "ipc"],
          }),
      }),
  });
  cleanups.push(() => services.close());
  const project = {
    id: "project",
    messages: [{ id: "m1", role: "user", text: "以后我喜欢简洁留白" }],
  };
  const request = {
    kind: "model",
    requestId: "same-request",
    scope: { projectId: "project", channel: "canvas", sessionId: "canvas-one" },
    input: {
      project,
      model: config,
      action: "chat",
      payload: { messages: [{ role: "user", content: "本次分析" }] },
    },
  };
  const [a, b] = await Promise.all([
    services.call("tasks.submit", request),
    services.call("tasks.submit", request),
  ]);
  expect(a.id).toBe(b.id);
  expect(
    await services.call("tasks.wait", { id: a.id, projectId: project.id }),
  ).toMatchObject({ ok: true, text: "实际测试结果" });
  expect(calls).toBe(1);
  expect(body.messages.some((m) => m.content.includes("简洁留白"))).toBe(true);
  expect((await services.call("runtime.status")).pid).not.toBe(process.pid);
  const detail = await services.call("tasks.detail", {
    id: a.id,
    projectId: project.id,
  });
  expect(detail.rules.snapshot.rules).toHaveLength(1);
  await services.call("learning.observe", {
    project: {
      id: "other",
      messages: [{ id: "new", role: "user", text: "以后我喜欢蓝色背景" }],
    },
  });
  expect(
    (await services.call("tasks.detail", { id: a.id, projectId: project.id }))
      .rules.snapshot,
  ).toEqual(detail.rules.snapshot);
  const events = await services.call("tasks.events", {
    id: a.id,
    projectId: project.id,
    limit: 2,
  });
  expect(events.hasMore).toBe(true);
  const next = await services.call("tasks.events", {
    id: a.id,
    projectId: project.id,
    after: events.cursor,
  });
  expect(next.events.every((e) => e.sequence > events.cursor)).toBe(true);
  const saved = JSON.parse(
    await fs.readFile(path.join(root, "agent-tasks", a.id + ".json"), "utf8"),
  );
  expect(saved.resultRef).toBe("result.json");
  expect(saved.result).toBeUndefined();
  await expect(
    services.call("tasks.detail", { id: a.id, projectId: "wrong" }),
  ).rejects.toThrow("不属于");
  expect(
    (
      await services.call("tasks.list", {
        projectId: "project",
        scope: { sessionId: "other-canvas" },
      })
    ).tasks,
  ).toHaveLength(0);
}, 30000);
