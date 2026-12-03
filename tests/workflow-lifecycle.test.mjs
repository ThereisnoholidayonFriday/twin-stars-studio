import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const roots = [],
  services = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  for (const root of roots.splice(0)) {
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-lifecycle-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
async function setup() {
  const profile = await fs.mkdtemp(
    path.join(os.tmpdir(), "twin-lifecycle-test-"),
  );
  roots.push(profile);
  const f = await fixture();
  const create = () => {
    const service = createWorkflowService({ profile, ...f });
    services.push(service);
    return service;
  };
  const service = create();
  await service.call("settings.save", settings);
  const project = await service.call("project.create", { name: "项目一" });
  return {
    profile,
    f,
    service,
    create,
    project,
    call: (action, input = {}) =>
      service.call(action, { projectId: project.id, ...input }),
  };
}
describe("project and conversation lifecycle", () => {
  it("persists names and pins across restart and lists only conversation metadata", async () => {
    const t = await setup(),
      sessionId = t.project.activeSessionId;
    await t.call("session.rename", { sessionId, name: "  产品讨论  " });
    await t.call("session.pin", { sessionId, pinned: true });
    await t.call("project.rename", { name: "  产品项目  " });
    await t.call("project.pin", { pinned: true });
    await t.service.call("project.create", { name: "未置顶的更新项目" });
    await t.service.close();
    const restarted = t.create();
    const workspace = await restarted.call("workspace.list");
    expect(workspace.projects[0]).toMatchObject({
      id: t.project.id,
      name: "产品项目",
    });
    expect(workspace.projects[0].sessions[0]).toMatchObject({
      id: sessionId,
      name: "产品讨论",
      pinnedAt: expect.any(String),
    });
    expect(workspace.projects[0].sessions[0]).not.toHaveProperty("messages");
    await restarted.call("session.pin", {
      projectId: t.project.id,
      sessionId,
      pinned: false,
    });
    expect(
      (await restarted.call("project.get", { projectId: t.project.id }))
        .sessions[0].pinnedAt,
    ).toBe("");
  });
  it("archives and restores a conversation without changing messages, files or production history", async () => {
    const t = await setup(),
      sessionId = t.project.activeSessionId;
    await t.call("task.chat", { text: "保留这一条原始讨论" });
    await t.service.runner.idle(t.project.id);
    await t.call("file.create", { name: "规则.md", content: "保持产品原色" });
    let project = await t.call("project.get");
    const before = structuredClone(project);
    project = await t.call("session.create", { name: "第二个对话" });
    const second = project.activeSessionId;
    await t.call("session.select", { sessionId });
    project = await t.call("session.status", { sessionId, status: "archived" });
    expect(project.activeSessionId).toBe(second);
    expect(project.sessions[0].messages).toEqual(before.sessions[0].messages);
    await expect(t.call("session.select", { sessionId })).rejects.toThrow(
      "恢复",
    );
    project = await t.call("session.status", { sessionId, status: "deleted" });
    expect(project.sessions[0].deleted).toBe(true);
    expect(project.files).toEqual(before.files);
    expect(project.run).toEqual(before.run);
    await t.service.close();
    const restarted = t.create();
    project = await restarted.call("session.status", {
      projectId: project.id,
      sessionId,
      status: "active",
    });
    expect(project.sessions[0].messages).toEqual(before.sessions[0].messages);
    expect(project.sessions[0].deleted).toBe(false);
    expect(project.sessions[0].archived).toBe(false);
  });
  it("handles the last conversation being removed and explicitly resumes through restore or create", async () => {
    const t = await setup(),
      sessionId = t.project.activeSessionId;
    let project = await t.call("session.status", {
      sessionId,
      status: "deleted",
    });
    expect(project.activeSessionId).toBe("");
    await expect(
      t.call("task.chat", { text: "不能发往隐藏对话" }),
    ).rejects.toThrow("新建或恢复");
    expect(t.f.calls).toHaveLength(0);
    project = await t.call("session.status", { sessionId, status: "active" });
    expect(project.activeSessionId).toBe(sessionId);
    await t.call("session.status", { sessionId, status: "archived" });
    project = await t.call("session.create", { name: "新任务讨论" });
    expect(project.activeSessionId).not.toBe(sessionId);
    expect(project.sessions).toHaveLength(2);
  });
  it("soft deletes and restores projects with original versions intact and blocks hidden project execution", async () => {
    const t = await setup();
    await t.call("file.create", { name: "保留.md", content: "original bytes" });
    const before = await t.call("project.get");
    await t.call("project.status", { status: "archived" });
    await expect(t.call("task.chat", { text: "不执行" })).rejects.toThrow(
      "恢复项目",
    );
    await t.call("project.status", { status: "deleted" });
    await expect(t.call("project.archive")).rejects.toThrow("回收站");
    await t.service.close();
    const restarted = t.create();
    let restored = await restarted.call("project.status", {
      projectId: before.id,
      status: "active",
    });
    expect(restored.files).toEqual(before.files);
    expect(restored.sessions).toEqual(before.sessions);
    expect(restored.run).toEqual(before.run);
    expect(
      (
        await restarted.call("file.read", {
          projectId: before.id,
          fileId: before.files[0].id,
        })
      ).content,
    ).toBe("original bytes");
  });
  it("rejects invalid lifecycle changes without changing any stored data", async () => {
    const t = await setup(),
      sessionId = t.project.activeSessionId;
    const before = await t.call("project.get");
    for (const [action, input] of [
      ["session.rename", { sessionId, name: " " }],
      ["project.rename", { name: "" }],
      ["session.pin", { sessionId, pinned: "true" }],
      ["session.status", { sessionId, status: "purge" }],
      ["project.status", { status: "purge" }],
      ["session.status", { sessionId: "missing", status: "deleted" }],
    ])
      await expect(t.call(action, input)).rejects.toThrow();
    expect(await t.call("project.get")).toEqual(before);
  });
  it("protects the active conversation while a model response is in flight", async () => {
    const t = await setup(),
      sessionId = t.project.activeSessionId;
    const original = t.f.models.invoke;
    let finish;
    const gate = new Promise((resolve) => {
      finish = resolve;
    });
    t.f.models.invoke = async (request) => {
      await gate;
      return original(request);
    };
    await t.call("task.chat", { text: "执行中的讨论" });
    try {
      await expect(
        t.call("session.status", { sessionId, status: "deleted" }),
      ).rejects.toThrow("正在执行");
      await expect(
        t.call("project.status", { status: "deleted" }),
      ).rejects.toThrow("正在执行");
    } finally {
      finish();
    }
    await t.service.runner.idle(t.project.id);
    const project = await t.call("project.get");
    expect(
      project.sessions[0].messages.some((m) => m.role === "assistant"),
    ).toBe(true);
    expect(project.sessions[0].deleted).not.toBe(true);
  });
});
