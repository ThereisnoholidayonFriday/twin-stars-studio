const fs = require("node:fs/promises");
const path = require("node:path");
const { atomic, read, id, hash } = require("./service-storage.cjs");
const { externalizeInput, hydrateInput } = require('./input-artifact.cjs');

// The worker owns durable task identity. Tools execute only through the allowlisted RPC.
function createAgentTasks({ profile, operations, notify = () => {} }) {
  const root = path.join(profile, "agent-tasks"),
    active = new Map(),
    locks = new Map();
  const results = require("./task-results.cjs").createTaskResults(profile);
  const file = (taskId) => path.join(root, id(taskId) + ".json");
  const eventStore = require("./run-events.cjs").createRunEvents((taskId) =>
    path.join(root, id(taskId)),
  );
  const visible = (task) => {
    if (!task) return task;
    const { input, result, ...value } = task;
    return value;
  };
  // Task payloads can contain hundreds of MB of source images. Timeline polling
  // retains only metadata; mutations always read the authoritative full task.
  const readDisplayTask = require('./run-display-cache.cjs').createRunDisplayReader({ select: visible, limit: 256 });
  async function getVisible(taskId, projectId) {
    const task = await readDisplayTask(file(taskId));
    if (!task || (projectId && task.projectId !== projectId)) throw new Error('任务不属于当前项目或已不存在');
    return task;
  }
  async function get(taskId, projectId) {
    const task = await read(file(taskId));
    if (!task || (projectId && task.projectId !== projectId))
      throw new Error("任务不属于当前项目或已不存在");
    return task;
  }
  async function save(task, type, detail = {}) {
    task.updatedAt = new Date().toISOString();
    await atomic(file(task.id), await externalizeInput(path.join(root, task.id), task));
    await eventStore.append(task.id, type, { status: task.status, ...detail });
    notify({ service: "tasks", id: task.id, projectId: task.projectId });
  }
  async function launch(task) {
    if (active.has(task.id)) return active.get(task.id);
    const work = (async () => {
      task.status = "running";
      task.startedAt = new Date().toISOString();
      await save(task, "task.started");
      try {
        task = await hydrateInput(path.join(root, task.id), task);
        const result = await operations.execute(task.kind, task.input, {
          taskId: task.id,
          projectId: task.projectId,
        });
        // Store returned results before announcing completion, including results arriving after pause.
        await results.save(task.id, result);
        task.resultRef = "result.json";
        task.runId = result?.runId;
        task.status = result?.runId
          ? "linked"
          : result?.ok === false
            ? "uncertain"
            : result?.awaitingInput
              ? "waiting"
              : "complete";
        task.error = result?.ok === false ? result.error : undefined;
        task.summary = String(result?.text || "").slice(0, 2000);
        await save(task, "task.result", {
          summary: result?.text,
          error: task.error,
          resultRef: "result.json",
        });
      } catch (error) {
        task.status = error.category === "validation" ? "failed" : "uncertain";
        task.error = error.message;
        if (error.taskId) task.providerTaskId = String(error.taskId);
        await save(task, "task.error", { error: error.message });
      }
      return task;
    })();
    active.set(task.id, work);
    work.finally(() => active.delete(task.id)).catch(() => {});
    return work;
  }
  async function submit(input) {
    const projectId = id(input.scope?.projectId),
      requestId = id(input.requestId);
    if (input.input?.project && input.input.project.id !== projectId)
      throw new Error("任务资料与项目范围不一致");
    if (!["project", "canvas", "brand"].includes(input.scope?.channel))
      throw new Error("任务来源无效");
    if (
      !["model", "chat", "max", "learning", "project-control"].includes(
        input.kind,
      )
    )
      throw new Error("未注册的 Agent 任务");
    const taskId = hash([projectId, requestId]).slice(0, 48);
    const fingerprint = hash([input.kind, input.scope, input.input]);
    if (locks.has(taskId)) {
      await locks.get(taskId);
      const existing = await get(taskId, projectId);
      if (existing.fingerprint !== fingerprint)
        throw new Error("同一请求编号不能提交不同任务");
      return visible(existing);
    }
    const work = (async () => {
      const existing = await read(file(taskId));
      if (existing) {
        if (existing.fingerprint !== fingerprint)
          throw new Error("同一请求编号不能提交不同任务");
        return visible(existing);
      }
      // Credentials are resolved by tools in the main process, never written in a task.
      if (
        /"(?:token|apiKey|api_key|authorization)"\s*:/i.test(
          JSON.stringify(input.input),
        )
      )
        throw new Error("任务不得包含凭据");
      const task = {
        id: taskId,
        requestId,
        projectId,
        scope: input.scope,
        kind: input.kind,
        fingerprint,
        input: input.input,
        status: "queued",
        createdAt: new Date().toISOString(),
      };
      await save(task, "task.queued");
      void launch(task).catch(() => {});
      return visible(task);
    })();
    locks.set(taskId, work);
    try {
      return await work;
    } finally {
      locks.delete(taskId);
    }
  }
  async function wait(taskId, projectId) {
    await get(taskId, projectId);
    await active.get(taskId);
    const task = await get(taskId, projectId);
    const result = task.resultRef ? await results.load(taskId) : task.result;
    if (result !== undefined) return result;
    throw new Error(task.error || "任务结果尚未确认；请查看记录，不会重复提交");
  }
  // Coalesce only simultaneous identical polls. No persistent index/cache may
  // hide repaired, externally changed, or migrated historical records.
  const listing = new Map(), readQueue = [];
  let listReads = 0;
  async function readListTask(file) {
    if (listReads >= 8) await new Promise(resolve => readQueue.push(resolve));
    else listReads++;
    try { return await readDisplayTask(file); }
    finally { const next = readQueue.shift(); if (next) next(); else listReads--; }
  }
  async function scanList(projectId, before, limit, scope) {
    const names = await fs.readdir(root).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
    const candidates = names.filter(n => /^[a-f0-9]{48}\.json$/.test(n));
    let unreadableCount = 0, cursor = 0;
    const rows = [];
    async function worker() {
      while (cursor < candidates.length) {
        const name = candidates[cursor++];
        let task;
        try {
          task = await readListTask(path.join(root, name));
          if (task && (typeof task !== 'object' || task.id !== name.slice(0, -5))) throw new Error('Invalid task record');
        } catch { unreadableCount++; continue; }
        if (!task || task.projectId !== projectId || (before && task.createdAt + task.id >= before) ||
            (scope?.sessionId && task.scope?.sessionId !== scope.sessionId)) continue;
        rows.push(task);
        rows.sort((a,b) => (b.createdAt + b.id).localeCompare(a.createdAt + a.id));
        // Keep only the requested page and one hasMore sentinel, not all tasks.
        if (rows.length > limit + 1) rows.pop();
      }
    }
    await Promise.all(Array.from({length: Math.min(8, candidates.length)}, worker));
    const tasks = rows.slice(0, limit).map(visible);
    return {tasks, unreadableCount, hasMore: rows.length > limit,
      cursor: tasks.at(-1) ? tasks.at(-1).createdAt + tasks.at(-1).id : before};
  }
  async function list(projectId, before = '', limit = 30, scope) {
    id(projectId);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid page size');
    const key = JSON.stringify([projectId, before, limit, scope?.sessionId || null]);
    let pending = listing.get(key);
    if (!pending) {
      pending = scanList(projectId, before, limit, scope).finally(() => { if (listing.get(key) === pending) listing.delete(key); });
      listing.set(key, pending);
    }
    return structuredClone(await pending);
  }
  async function control(taskId, projectId, action) {
    const task = await get(taskId, projectId);
    if (!["pause", "cancel", "resume", "query"].includes(action))
      throw new Error("未注册的任务控制");
    if (task.runId) return action === "query" ? visible(task) : operations.controlRun(task.runId, action);
    if (action === "query") {
      if (active.has(taskId)) return visible(task);
      const result = await operations.reconcile?.(await hydrateInput(path.join(root, task.id), task));
      if (result) {
        await results.save(taskId, result);
        task.resultRef = "result.json";
        task.runId = result.runId;
        task.status = result.runId ? "linked" :
          result.status === "pending"
            ? "uncertain"
            : result.ok === false
              ? "failed"
              : "complete";
        await save(task, "task.reconciled", {
          summary:
            result.status === "pending"
              ? "原请求仍在处理；未重新提交"
              : "已核对并保存原请求结果",
          resultRef: "result.json",
        });
      } else
        throw new Error(
          "没有可查询的原请求结果，请核对提供商记录；不会重新提交",
        );
      return visible(task);
    }
    if (action === "resume") {
      if (task.status === "paused" && !task.startedAt && !active.has(taskId)) {
        void launch(task);
        return visible(task);
      }
      throw new Error("已发出的请求不能重发；请核对原请求及已保存结果");
    }
    if (active.has(taskId)) {
      await operations.stop(taskId);
    } else if (task.status === "queued")
      task.status = action === "cancel" ? "cancelled" : "paused";
    // Control intent is a separate record, so a late result cannot be overwritten by stale state.
    await atomic(path.join(root, taskId, "control.json"), {
      action,
      requestedAt: new Date().toISOString(),
    });
    await eventStore.append(taskId, "task.control", {
      status: task.status,
      summary:
        action === "pause"
          ? "已停止新增调用；等待中的请求可能仍在服务端处理"
          : "取消后续执行，保留实际结果",
    });
    return visible(task);
  }
  async function recover() {
    const report = { checkedAt: new Date().toISOString(), recovered: [], issues: [] };
    const names = await fs.readdir(root).catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    for (const name of names.filter((n) => /^[a-f0-9]{48}\.json$/.test(n))) {
      try {
        const task = await read(path.join(root, name));
        if (!task || typeof task !== 'object' || task.id !== name.slice(0, -5)) throw new Error('Invalid task record');
        // One-time local migration; no execution or provider request is involved.
        if (task.input !== undefined) await atomic(path.join(root, name), await externalizeInput(path.join(root, task.id), task));
        if (["running", "queued", "uncertain"].includes(task.status)) {
          const receipt = await results.load(task.id);
          if (receipt) {
            task.resultRef = "result.json";
            task.runId = receipt.runId;
            task.status = receipt.runId
              ? "linked"
              : receipt.awaitingInput
                ? "waiting"
                : receipt.ok === false
                  ? "uncertain"
                  : "complete";
            task.error = receipt.error;
          } else {
            task.status = "uncertain";
            task.error = "软件重启前结果未确认，保留请求记录，不自动重发";
          }
          await save(task, "task.recovered");
          report.recovered.push(task.id);
        }
      } catch (error) {
        // Isolate a damaged task or failed migration; preserve its original file.
        // A recovery error is never permission to execute or resend the task.
        report.issues.push({ id: name.slice(0, -5), reasonCode: error.category === 'storage' ? 'task_recovery_storage_failed' : 'invalid_task_record' });
      }
    }
    try { await atomic(path.join(profile, 'diagnostics', 'task-recovery.json'), report); }
    catch { report.reportWriteFailed = true; }
    if (report.issues.length || report.reportWriteFailed) notify({ service: 'runtime', state: 'recovery-issues', error: '部分任务记录未能恢复；原文件已保留，其他任务仍可使用。', count: report.issues.length });
    return report;
  }
  return {
    submit,
    get: getVisible,
    wait,
    list,
    control,
    recover,
    record: async (taskId, type, detail) => {
      const task = await get(taskId);
      await eventStore.append(taskId, type, detail);
      notify({ service: "tasks", id: taskId, projectId: task.projectId });
    },
    events: async (taskId, projectId, after, limit) => {
      await get(taskId, projectId);
      return eventStore.list(taskId, after, limit);
    },
    detail: async (taskId, projectId) => {
      const t = await get(taskId, projectId);
      return {
        ...visible(t),
        result: t.resultRef
          ? await results.load(taskId)
          : t.result || (await read(path.join(root, taskId, "partial.json"))),
        rules: await read(path.join(root, taskId, "rules.json")),
      };
    },
  };
}
module.exports = { createAgentTasks };

