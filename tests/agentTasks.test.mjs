import { it, expect, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createAgentTasks } from "../desktop/agent-tasks.cjs";
import { atomic } from "../desktop/service-storage.cjs";
const roots = [];
async function fixture(execute = async () => ({ ok: true, text: "实际结论" })) {
  const profile = await fs.mkdtemp(
    path.join(os.tmpdir(), "studio-agent-task-"),
  );
  roots.push(profile);
  return {
    profile,
    tasks: createAgentTasks({
      profile,
      operations: {
        execute,
        stop: async () => true,
        controlRun: async () => ({ status: "paused" }),
      },
    }),
  };
}
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (
      path.dirname(root) !== path.resolve(os.tmpdir()) ||
      !path.basename(root).startsWith("studio-agent-task-")
    )
      throw Error("Unexpected path");
    await fs.rm(root, { recursive: true, force: true });
  }
});
const input = {
  kind: "model",
  requestId: "request-1",
  scope: { projectId: "p", channel: "canvas", sessionId: "canvas-1" },
  input: { model: { id: "model" }, action: "chat", payload: { messages: [] } },
};
it('polls large task metadata without repeatedly parsing source images and invalidates changed state', async () => {
  const spy = vi.spyOn(fs, 'readFile');
  try {
    const { tasks, profile } = await fixture();
    const task = await tasks.submit({ ...input, input: { ...input.input, originalPixels: 'x'.repeat(4 * 1024 * 1024) } });
    await tasks.wait(task.id, 'p');
    const file = path.join(profile, 'agent-tasks', task.id + '.json');
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    spy.mockClear();
    for (let i = 0; i < 30; i++) {
      const [shown, list] = await Promise.all([tasks.get(task.id, 'p'), tasks.list('p')]);
      expect(shown).not.toHaveProperty('input'); expect(shown).not.toHaveProperty('result');
      expect(JSON.stringify(shown).length).toBeLessThan(3000);
      expect(list.tasks[0].status).toBe('complete');
      shown.status = 'client-only-mutation';
    }
    expect(spy.mock.calls.filter(([name]) => name === file)).toHaveLength(1);
    await expect(tasks.get(task.id, 'different-project')).rejects.toThrow('不属于');
    await atomic(file, { ...stored, status: 'paused' });
    expect((await tasks.get(task.id, 'p')).status).toBe('paused');
    expect((await tasks.list('p')).tasks[0].status).toBe('paused');
    await fs.rm(file);
    await expect(tasks.get(task.id, 'p')).rejects.toThrow('不存在');
    expect((await tasks.list('p')).tasks).toEqual([]);
  } finally { spy.mockRestore(); }
});
it("deduplicates concurrent submissions, persists result and rejects changed input or project scope", async () => {
  let calls = 0;
  const { tasks, profile } = await fixture(async () => {
    calls++;
    return { ok: true, text: "观察" };
  });
  const [a, b] = await Promise.all([tasks.submit(input), tasks.submit(input)]);
  expect(a.id).toBe(b.id);
  expect(await tasks.wait(a.id, "p")).toEqual({ ok: true, text: "观察" });
  expect(calls).toBe(1);
  await expect(
    tasks.submit({ ...input, input: { changed: true } }),
  ).rejects.toThrow("同一请求");
  await expect(tasks.get(a.id, "other")).rejects.toThrow("不属于");
  const again = createAgentTasks({
    profile,
    operations: {
      execute: () => {
        throw Error("Must not rerun");
      },
    },
  });
  await again.recover();
  expect(await again.wait(a.id, "p")).toEqual({ ok: true, text: "观察" });
  expect(
    (await again.list("p", "", 30, { sessionId: "other" })).tasks,
  ).toHaveLength(0);
  expect((await again.events(a.id, "p")).events.map((e) => e.sequence)).toEqual(
    [1, 2, 3],
  );
});
it("keeps an unknown paid request uncertain after restart and never silently resubmits", async () => {
  const { tasks, profile } = await fixture(async () => {
    throw Error("connection lost");
  });
  const row = await tasks.submit(input);
  await expect(tasks.wait(row.id, "p")).rejects.toThrow("connection lost");
  expect((await tasks.get(row.id, "p")).status).toBe("uncertain");
  const saved = JSON.parse(
    await fs.readFile(path.join(profile, "agent-tasks", row.id + ".json")),
  );
  await atomic(path.join(profile, "agent-tasks", row.id + ".json"), {
    ...saved,
    status: "running",
  });
  await tasks.recover();
  expect((await tasks.get(row.id, "p")).status).toBe("uncertain");
  await expect(tasks.control(row.id, "p", "resume")).rejects.toThrow(
    "不能重发",
  );
});
it("preserves a result arriving after a pause, with no new provider request", async () => {
  let resolve,
    calls = 0;
  const { tasks } = await fixture(() => {
    calls++;
    return new Promise((r) => (resolve = r));
  });
  const row = await tasks.submit(input);
  while (!resolve) await new Promise((r) => setTimeout(r, 5));
  await tasks.control(row.id, "p", "pause");
  resolve({ ok: true, text: "晚到结果" });
  expect(await tasks.wait(row.id, "p")).toEqual({ ok: true, text: "晚到结果" });
  expect(calls).toBe(1);
});
it("refuses credentials and unknown tools before execution", async () => {
  const { tasks } = await fixture();
  await expect(
    tasks.submit({ ...input, input: { token: "secret" } }),
  ).rejects.toThrow("凭据");
  await expect(tasks.submit({ ...input, kind: "shell" })).rejects.toThrow(
    "未注册",
  );
  expect((await tasks.list("p")).tasks).toHaveLength(0);
});

it("rejects simultaneous reuse of an id for a different payload", async () => {
  const { tasks } = await fixture();
  const requests = await Promise.allSettled([
    tasks.submit(input),
    tasks.submit({ ...input, input: { different: true } }),
  ]);
  expect(requests[0].status).toBe("fulfilled");
  expect(requests[1].status).toBe("rejected");
  await tasks.wait(requests[0].value.id, "p");
});
it("reconciles an existing provider request without executing generation again", async () => {
  let calls = 0,
    queries = 0;
  const { tasks, profile } = await fixture(async () => {
    calls++;
    throw Object.assign(Error("unknown"), { taskId: "provider-1" });
  });
  const a = await tasks.submit(input);
  await expect(tasks.wait(a.id, "p")).rejects.toThrow("unknown");
  const recovered = createAgentTasks({
    profile,
    operations: {
      execute: () => {
        throw Error("Must not replay");
      },
      reconcile: async (task) => {
        queries++;
        expect(task.providerTaskId).toBe("provider-1");
        return { ok: true, text: "原请求结果" };
      },
    },
  });
  await recovered.control(a.id, "p", "query");
  expect(await recovered.wait(a.id, "p")).toEqual({
    ok: true,
    text: "原请求结果",
  });
  expect(calls).toBe(1);
  expect(queries).toBe(1);
});
it("recovers a desktop receipt after worker loss and stores image bytes separately", async () => {
  const { profile, tasks } = await fixture(async () => {
    throw Error("worker lost");
  });
  const a = await tasks.submit(input);
  await expect(tasks.wait(a.id, "p")).rejects.toThrow();
  const { createTaskResults } = await import("../desktop/task-results.cjs");
  const results = createTaskResults(profile);
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1EAAAAASUVORK5CYII=";
  await results.save(a.id, { ok: true, images: [png] });
  await tasks.recover();
  expect((await tasks.wait(a.id, "p")).images).toEqual([png]);
  const saved = JSON.parse(
    await fs.readFile(path.join(profile, "agent-tasks", a.id, "result.json")),
  );
  expect(saved.images[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(saved)).not.toContain("base64");
});

it('queries a linked Max task without changing its control state', async()=>{let controls=0;const {profile}=await fixture();const tasks=createAgentTasks({profile,operations:{execute:async()=>({runId:'max-run',run:{id:'max-run'}}),controlRun:()=>{controls++;}}});const a=await tasks.submit({...input,kind:'max'});await tasks.wait(a.id,'p');expect((await tasks.control(a.id,'p','query')).runId).toBe('max-run');expect(controls).toBe(0);await expect(tasks.control(a.id,'p','unknown')).rejects.toThrow('未注册');});
