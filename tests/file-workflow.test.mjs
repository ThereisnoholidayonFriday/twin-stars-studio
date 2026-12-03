import { describe, it, expect, afterEach } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { unzipSync } from "fflate";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const roots = [],
  services = [];
afterEach(async () => {
  for (const s of services.splice(0)) await s.close();
  for (const root of roots.splice(0)) {
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-workflow-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-workflow-test-"));
  roots.push(root);
  const f = await fixture(),
    s = createWorkflowService({ profile: root, ...f });
  services.push(s);
  await s.call("settings.save", settings);
  let p = await s.call("project.create", { name: "六图验收" });
  const id = p.id;
  const call = (action, input = {}) =>
    s.call(action, { projectId: id, ...input });
  await call("files.import", {
    role: "product",
    files: [{ name: "产品.png", data: f.bytes.toString("base64") }],
  });
  await call("files.import", {
    role: "requirements",
    files: [
      {
        name: "图需.md",
        data: Buffer.from("六张商品图，128 × 128，中文，绿色，无文字").toString(
          "base64",
        ),
      },
    ],
  });
  const get = () => call("project.get");
  const wait = async () => {
    await s.runner.idle(id);
    return get();
  };
  return { s, f, root, id, call, get, wait };
}
async function analyze(t, mode = "set") {
  await t.call("task.submit", { text: "制作六张商品图", mode });
  const p = await t.wait();
  expect(p.run.state).toBe(
    mode === "documents" ? "documents_ready" : "awaiting_plan",
  );
  return p;
}
async function sample(t) {
  let p = await analyze(t);
  await t.call("task.confirmPlan", { signature: p.planSignature });
  p = await t.wait();
  expect(p.run.state).toBe("awaiting_sample");
  return p;
}
async function batch(t) {
  let p = await sample(t);
  await t.call("task.confirmSample", {
    signature: p.planSignature,
    jobId: p.run.jobs[0].id,
  });
  p = await t.wait();
  expect(p.run.jobs).toHaveLength(6);
  return p;
}
describe("file-driven production workflow", () => {
  it("keeps confirmation blocked when requested directions or their style rationale are missing", async () => {
    const t = await setup();
    const invoke = t.f.models.invoke;
    t.f.models.invoke = async (request) => {
      const response = await invoke(request);
      if (request.payload.prompt.startsWith("任务：")) {
        const value = JSON.parse(response.text);
        delete value.plan.styleReason;
        response.text = JSON.stringify(value);
      }
      return response;
    };
    await t.call("task.message", { text: "给我两个方案" });
    const p = await t.wait();
    expect(p.run.state).toBe("awaiting_input");
    expect(p.run.gaps.join(" ")).toContain("2 个方案方向");
    expect(p.run.gaps.join(" ")).toContain("风格选择依据");
    await expect(
      t.call("task.confirmPlan", { signature: p.planSignature }),
    ).rejects.toThrow();
    expect(p.run.jobs).toHaveLength(0);
  });
  it("uses global defaults despite a stale composer model, without generating or changing image settings", async () => {
    const t = await setup();
    const alternate = {
      ...settings.models[0],
      id: "chosen-text",
      name: "选中的对话模型",
    };
    await t.call("settings.save", {
      ...settings,
      models: [...settings.models, alternate],
    });
    await t.call("task.message", {
      text: "只出方案与提示词",
      analysisModelId: alternate.id,
    });
    const p = await t.wait();
    expect(p.run.state).toBe("documents_ready");
    expect(
      t.f.calls.find((c) => c.payload.prompt.startsWith("任务：")).model.id,
    ).toBe(settings.defaults.analysis);
    expect(p.run.modelConfigs.image.id).toBe(settings.defaults.image);
    expect(p.run.jobs).toHaveLength(0);
    await t.call("task.message", { text: "背景改一下" });
    const after = await t.get();
    expect(after.sessions[0].messages.at(-1).text).toContain("哪张图片");
    expect(after.plan).toEqual(p.plan);
  });
  it("switches between complete requested directions with version checking and new approval, preserving previous image files", async () => {
    const t = await setup();
    let p = await batch(t);
    const plan = structuredClone(p.plan);
    const second = {
      id: "warm",
      title: "暖色庭院",
      style: "暖色庭院",
      reason: "用户要求庭院场景，暖色光线强调使用氛围。",
      slots: plan.slots.map((s) => ({
        ...s,
        scene: "庭院",
        style: "暖色庭院",
        prompt: s.prompt + " 庭院暖色光线",
      })),
      sampleSlotId: plan.sampleSlotId,
      sampleReason: plan.sampleReason,
    };
    plan.activeDirectionId = "natural";
    plan.styleReason = "按产品资料保留真实颜色，简洁背景突出结构。";
    plan.directions = [
      {
        id: "natural",
        title: "自然简洁",
        reason: plan.styleReason,
        ...structuredClone(p.plan),
      },
      second,
    ];
    await t.s.runner.writePlan(p, plan, "用户提供两个方向");
    await t.s.store.save(p);
    p = await t.get();
    const before = p;
    p = await t.call("plan.selectDirection", {
      directionId: "warm",
      signature: p.planSignature,
    });
    expect(p.plan.activeDirectionId).toBe("warm");
    expect(p.plan.styleReason).toBe(second.reason);
    expect(p.plan.slots).toEqual(second.slots);
    expect(p.run.state).toBe("awaiting_plan");
    expect(p.run.jobs).toEqual(before.run.jobs);
    expect(p.run.approvals.some((a) => a.signature === p.planSignature)).toBe(
      false,
    );
    expect(t.f.counts().imageCount).toBe(6);
    await expect(
      t.call("plan.selectDirection", {
        directionId: "natural",
        signature: before.planSignature,
      }),
    ).rejects.toThrow("方案已更新");
    p = await t.call("plan.selectDirection", {
      directionId: "natural",
      signature: p.planSignature,
    });
    expect(p.plan.slots).toEqual(before.plan.slots);
  });
  it("restores verified backups without overwriting current projects or libraries and preserves completed version bindings", async () => {
    const t = await setup();
    const item = await t.call("library.save", {
      type: "brands",
      name: "品牌规范",
      text: "准确保留产品颜色",
      files: [],
    });
    await t.call("library.apply", { id: item.id, version: item.version });
    let p = await batch(t);
    await t.call("image.decide", {
      jobIds: p.run.jobs.map((j) => j.id),
      decision: "adopt",
    });
    const backup = await t.call("workspace.backup");
    const id = path.basename(backup.path);
    expect((await t.call("workspace.backups"))[0].id).toBe(id);
    p = await t.get();
    const file = p.files.find((f) => f.name === "图需.json");
    await t.call("file.edit", {
      fileId: file.id,
      expectedVersion: file.versions.at(-1).id,
      content: JSON.stringify({ ...p.plan, style: "备份之后的工作" }),
    });
    const report = await t.call("workspace.restore", { backupId: id });
    expect(report.projects).toHaveLength(1);
    const restored = await t.s.call("project.get", {
      projectId: report.projects[0].id,
    });
    expect(restored.id).not.toBe(t.id);
    expect(restored.plan.style).toBe(p.plan.style);
    expect((await t.get()).plan.style).toBe("备份之后的工作");
    expect(Object.values(restored.adopted).filter(Boolean)).toHaveLength(6);
    expect(restored.run.approvals).toEqual(p.run.approvals);
    expect(restored.bindings[0].id).not.toBe(item.id);
    expect(
      (await t.call("library.list")).filter((i) => i.name === "品牌规范"),
    ).toHaveLength(2);
    expect(t.f.calls.filter((c) => c.action === "image")).toHaveLength(6);
    const first = p.files[0].versions[0];
    await fs.writeFile(
      path.join(backup.path, "objects", first.hash),
      "corrupted",
    );
    await expect(t.call("workspace.restore", { backupId: id })).rejects.toThrow(
      "完整性校验失败",
    );
    expect(await t.s.store.list()).toHaveLength(2);
    await expect(
      t.call("workspace.restore", { backupId: "../outside" }),
    ).rejects.toThrow();
  });
  it("optimizes an oversized API reference while preserving the original and recording the exact transmitted bytes", async () => {
    const t = await setup();
    const data = Buffer.concat([t.f.bytes, Buffer.alloc(9 * 1024 * 1024)]);
    await t.call("files.import", {
      role: "reference",
      files: [{ name: "大型参考.png", data: data.toString("base64") }],
    });
    const p = await t.s.store.get(t.id),
      f = p.files.find((f) => f.label === "大型参考.png");
    const snapshots = [];
    const encoded = await t.s.runner.image(f, true, (r) => snapshots.push(r));
    expect(Buffer.from(encoded.split(",")[1], "base64").length).toBeLessThan(
      8 * 1024 * 1024,
    );
    expect(snapshots[0].optimized).toBe(true);
    expect((await t.s.store.bytes(f)).equals(data)).toBe(true);
    expect(await fs.readFile(t.s.store.objectPath(snapshots[0].hash))).toEqual(
      Buffer.from(encoded.split(",")[1], "base64"),
    );
  });
  it("restoring identical plan text still requires a new version-bound approval", async () => {
    const t = await setup();
    const p = await sample(t);
    const f = p.files.find((f) => f.name === "图需.json"),
      old = await t.s.store.content(p, "图需.json");
    const changed = structuredClone(p.plan);
    changed.slots[2].copy = "新文案";
    await t.call("file.edit", {
      fileId: f.id,
      expectedVersion: f.versions.at(-1).id,
      content: JSON.stringify(changed),
    });
    const current = await t.get(),
      now = current.files.find((v) => v.id === f.id);
    await t.call("file.edit", {
      fileId: f.id,
      expectedVersion: now.versions.at(-1).id,
      content: old,
    });
    const restored = await t.get();
    expect(restored.planSignature).not.toBe(p.planSignature);
    await expect(
      t.call("task.confirmPlan", { signature: p.planSignature }),
    ).rejects.toThrow("方案已更新");
  });
  it("resumes a saved image check without creating another paid request", async () => {
    const t = await setup();
    let p = await sample(t);
    const stored = await t.s.store.get(t.id);
    stored.run.jobs[0].status = "checking";
    stored.run.state = "paused";
    stored.run.resumeKind = "sample";
    await t.s.store.save(stored);
    await t.call("task.resume");
    p = await t.wait();
    expect(p.run.jobs).toHaveLength(1);
    expect(p.run.jobs[0].status).toBe("completed");
    expect(t.f.counts().imageCount).toBe(1);
  });
  it("keeps complete supplied JSON slots and prompt text verbatim without treating upload as approval", async () => {
    const t = await setup();
    const { PLAN_SCHEMA } = require("../desktop/workflow-plan.cjs");
    const slot = {
      ...PLAN_SCHEMA.slots[0],
      title: "沿用既有标题",
      width: 128,
      height: 128,
      copy: "固定文案",
      referenceIds: ["产品.png"],
      sourceIds: [],
      prompt: "EXACT supplied prompt — preserve every word",
    };
    const supplied = {
      style: "已有整体方向",
      sampleSlotId: slot.id,
      sampleReason: "已有样图选择",
      slots: [slot],
    };
    await t.call("files.import", {
      role: "requirements",
      files: [
        {
          name: "完整方案.json",
          data: Buffer.from(JSON.stringify(supplied)).toString("base64"),
        },
      ],
    });
    const p = await analyze(t);
    expect(p.plan.slots).toHaveLength(1);
    expect(p.plan.slots[0].prompt).toBe(slot.prompt);
    expect(p.plan.slots[0].title).toBe(slot.title);
    expect(p.run.approvals).toHaveLength(0);
    expect(t.f.counts().imageCount).toBe(0);
  });
  it("reports a rejected repair as incomplete without repeating successful slots or the rejected request", async () => {
    const t = await setup();
    const before = await batch(t);
    const original = t.f.models.invoke;
    let submissions = 0;
    t.f.models.invoke = async (req) => {
      if (req.action === "image") {
        submissions++;
        t.f.records.set(req.callId, { status: "failed" });
        throw Object.assign(Error("HTTP 403 · 账户额度不足"), {
          httpStatus: 403,
        });
      }
      return original(req);
    };
    await t.call("task.revise", {
      text: "第3张背景改为庭院",
      scope: "slot",
      slotIds: ["image-3"],
      generate: true,
    });
    const after = await t.wait();
    expect(after.run.label).toContain("返修未完成");
    expect(after.run.jobs.at(-1).status).toBe("failed");
    expect(after.run.jobs.at(-1).error).toContain("额度不足");
    expect(after.run.jobs.slice(0, 6)).toEqual(before.run.jobs);
    expect(submissions).toBe(1);
    expect(after.run.state).toBe("awaiting_review");
  });
  it("switches a retry model only for the chosen slot, retaining other adopted images and the repair base", async () => {
    const t = await setup();
    let p = await batch(t);
    await t.call("image.decide", {
      jobIds: p.run.jobs.map((j) => j.id),
      decision: "adopt",
    });
    const before = await t.get();
    const backup = {
      ...settings.models[1],
      id: "backup-image",
      name: "备用模型",
      baseUrl: "https://backup.invalid/v1",
    };
    await t.call("settings.save", {
      ...settings,
      models: [...settings.models, backup],
    });
    await t.call("task.retry", {
      slotId: "image-3",
      baseJobId: p.run.jobs[2].id,
      imageModelId: backup.id,
      signature: p.planSignature,
    });
    p = await t.wait();
    expect(p.run.jobs).toHaveLength(7);
    expect(p.run.jobs.slice(0, 6)).toEqual(before.run.jobs);
    expect(p.run.modelConfigs).toEqual(before.run.modelConfigs);
    expect(p.run.jobs.at(-1).snapshot.models.image).toEqual(
      expect.objectContaining(backup),
    );
    expect(p.run.jobs.at(-1).snapshot.styleReference.jobId).toBe(
      before.run.jobs[2].id,
    );
    expect(t.f.calls.filter((c) => c.action === "image").at(-1).model.id).toBe(
      backup.id,
    );
    for (const slot of p.plan.slots.filter((s) => s.id !== "image-3")) {
      expect(p.signatures[slot.id]).toBe(before.signatures[slot.id]);
      expect(p.adopted[slot.id]).toBe(before.adopted[slot.id]);
    }
    expect(p.signatures["image-3"]).not.toBe(before.signatures["image-3"]);
    expect(p.adopted["image-3"]).toBe("");
    expect(p.run.approvals.at(-1)).toEqual(
      expect.objectContaining({
        kind: "repair",
        actor: "user",
        slotIds: ["image-3"],
        signature: p.planSignature,
        imageModelId: backup.id,
      }),
    );
    await t.call("image.decide", {
      jobIds: [p.run.jobs.at(-1).id],
      decision: "adopt",
    });
    const pack = await t.call("delivery.export");
    expect(pack.items.filter((i) => i.status === "missing")).toHaveLength(0);
    await t.call("task.retry", {
      slotId: "image-3",
      imageModelId: backup.id,
      signature: before.planSignature,
    });
    p = await t.wait();
    expect(p.run.error).toContain("方案已更新");
    expect(p.run.jobs).toHaveLength(7);
    const reused = await t.call("project.reuse");
    expect(reused.run.slotImageModels).toEqual({});
    expect(reused.run.total).toBe(6);
    expect(reused.run.state).toBe("awaiting_plan");
    expect(reused.run.modelConfigs.image.id).toBe(settings.defaults.image);
    expect(reused.run.approvals).toHaveLength(0);
  });
  it("continues other slots after a definite image failure and exports an accurate partial delivery", async () => {
    const t = await setup();
    const original = t.f.models.invoke;
    let count = 0;
    t.f.models.invoke = async (req) => {
      if (req.action === "image" && ++count === 3) {
        t.f.records.set(req.callId, { status: "failed" });
        throw Object.assign(Error("provider rejected"), { httpStatus: 400 });
      }
      return original(req);
    };
    let p = await batch(t);
    expect(p.run.jobs.filter((j) => j.status === "completed")).toHaveLength(5);
    expect(p.run.jobs.find((j) => j.slotId === "image-3").status).toBe(
      "failed",
    );
    await t.call("image.decide", {
      jobIds: p.run.jobs
        .filter((j) => j.status === "completed")
        .map((j) => j.id),
      decision: "adopt",
    });
    const pack = await t.call("delivery.export");
    expect(pack.items.filter((i) => i.status === "missing")).toEqual([
      expect.objectContaining({ slotId: "image-3" }),
    ]);
    p = await t.get();
    expect(p.run.state).toBe("partial");
  });
  it("rejects model changes outside the user-selected slot before saving files or generating", async () => {
    const t = await setup();
    const p = await sample(t),
      before = JSON.stringify(p.plan);
    const original = t.f.models.invoke;
    t.f.models.invoke = async (req) => {
      const response = await original(req);
      if (req.payload.prompt.startsWith("用户明确修改：")) {
        const value = JSON.parse(response.text);
        value.plan.slots[1].copy = "unrequested";
        response.text = JSON.stringify(value);
      }
      return response;
    };
    await t.call("task.revise", {
      text: "第3张改背景",
      scope: "slot",
      slotIds: ["image-3"],
      generate: true,
    });
    const changed = await t.wait();
    expect(changed.run.state).toBe("failed");
    expect(JSON.stringify(changed.plan)).toBe(before);
    expect(t.f.counts().imageCount).toBe(1);
  });
  it("binds batch results to the exact confirmed sample version", async () => {
    const t = await setup();
    let p = await batch(t);
    await t.call("image.decide", {
      jobIds: p.run.jobs.map((j) => j.id),
      decision: "adopt",
    });
    const ids = p.run.jobs.map((j) => j.id);
    await t.call("task.retry", { slotId: "image-1" });
    p = await t.wait();
    const newSample = p.run.jobs.at(-1);
    await t.call("task.confirmSample", {
      signature: p.planSignature,
      jobId: newSample.id,
    });
    p = await t.wait();
    expect(t.f.counts().imageCount).toBe(12);
    expect(p.run.jobs.slice(0, 6).map((j) => j.id)).toEqual(ids);
    expect(p.run.jobs.at(-1).snapshot.styleReference.jobId).toBe(newSample.id);
    expect(
      Object.entries(p.adopted).filter(
        ([id, value]) => id !== "image-1" && value,
      ),
    ).toHaveLength(0);
  }, 30000);
  it("selectively migrates old projects and libraries without replaying legacy runs", async () => {
    const t = await setup();
    const old = {
      projects: [
        {
          id: "old-1",
          name: "旧项目",
          assets: [
            {
              id: "a",
              name: "现有图",
              url: t.f.source,
              materialRole: "product",
            },
            { id: "missing", name: "缺失外链", url: "file:///missing.png" },
          ],
          messages: [{ role: "user", text: "原有对话" }],
          requirements: [{ id: "r", title: "主图", description: "保持产品" }],
          maxWorkflow: { approved: true },
          nodes: [{ id: "canvas-node" }],
        },
        { id: "not-selected", name: "不导入" },
      ],
      brands: [{ id: "b", brand: "品牌", brandRules: "规则" }],
      promptLibrary: [{ id: "pr", title: "提示词", prompt: "保留结构" }],
      sharedAssets: [{ id: "shared", name: "库素材", url: t.f.source }],
    };
    const result = await t.s.call("workspace.legacy", {
      state: old,
      projectIds: ["old-1"],
    });
    expect(result.projects).toHaveLength(1);
    expect(result.missing).toHaveLength(1);
    const p = await t.s.call("project.get", {
      projectId: result.projects[0].id,
    });
    expect(p.run.approvals).toHaveLength(0);
    expect(p.run.jobs).toHaveLength(0);
    expect(p.files.some((f) => f.name === "旧项目历史.json")).toBe(true);
    expect(p.sessions[0].messages[0].text).toBe("原有对话");
    const w = await t.s.call("workspace.list");
    expect(w.libraries.map((i) => i.type).sort()).toEqual([
      "assets",
      "brands",
      "prompts",
    ]);
    expect(t.f.counts().imageCount).toBe(0);
  });
  it("uses the real parsing worker and records document source text before any model call", async () => {
    const root = await fs.mkdtemp(
      path.join(os.tmpdir(), "twin-workflow-test-"),
    );
    roots.push(root);
    const f = await fixture();
    const s = createWorkflowService({ profile: root, models: f.models });
    services.push(s);
    const p = await s.call("project.create", { name: "真实解析" });
    await s.call("files.import", {
      projectId: p.id,
      role: "requirements",
      files: [
        {
          name: "原文.md",
          data: Buffer.from("精确文案：不可改写\n尺寸 1024 × 1024").toString(
            "base64",
          ),
        },
      ],
    });
    const current = await s.call("project.get", { projectId: p.id });
    expect(current.sources[0].status).toBe("ready");
    const extracted = current.files.find(
      (f) => f.id === current.sources[0].extractedId,
    );
    const read = await s.call("file.read", {
      projectId: p.id,
      fileId: extracted.id,
    });
    expect(read.content).toContain("精确文案：不可改写");
    expect(f.calls).toHaveLength(0);
    await expect(
      s.call("file.create", {
        projectId: p.id,
        name: "../outside.md",
        content: "bad",
      }),
    ).rejects.toThrow("文件名无效");
  });
  it("runs six slots through both user gates, reviews actual pixels, repairs only slot 3, and exports adopted versions", async () => {
    const t = await setup();
    expect(t.f.counts().imageCount).toBe(0);
    let p = await sample(t);
    expect(t.f.counts().imageCount).toBe(1);
    expect(p.run.jobs[0].basic.ok).toBe(true);
    expect(
      t.f.calls.filter((c) => c.payload.prompt.startsWith("第一张"))[0].payload
        .images,
    ).toHaveLength(2);
    await t.call("task.confirmSample", {
      signature: p.planSignature,
      jobId: p.run.jobs[0].id,
    });
    p = await t.wait();
    expect(t.f.counts().imageCount).toBe(6);
    await t.call("image.decide", {
      jobIds: p.run.jobs.map((j) => j.id),
      decision: "adopt",
    });
    const old = p.run.jobs.map((j) => j.id);
    await t.call("task.revise", {
      text: "第3张背景换成庭院，其他不动",
      scope: "slot",
      slotIds: ["image-3"],
      generate: true,
    });
    p = await t.wait();
    expect(p.run.jobs).toHaveLength(7);
    expect(p.run.jobs.at(-1).slotId).toBe("image-3");
    expect(p.run.jobs.slice(0, 6).map((j) => j.id)).toEqual(old);
    expect(Object.values(p.adopted).filter(Boolean)).toHaveLength(5);
    await t.call("image.decide", {
      jobIds: [p.run.jobs.at(-1).id],
      decision: "adopt",
    });
    const exported = await t.call("delivery.export", {
      includeDocuments: true,
    });
    const entries = unzipSync(Buffer.from(exported.data, "base64")),
      manifest = JSON.parse(Buffer.from(entries["交付清单.json"]).toString());
    expect(manifest.delivered).toBe(6);
    expect(manifest.items.find((i) => i.slotId === "image-3").jobId).toBe(
      p.run.jobs.at(-1).id,
    );
    expect(
      Object.keys(entries).filter((n) => n.startsWith("成图/")),
    ).toHaveLength(6);
  }, 30000);
  it("refuses stale confirmations, preserves original uploads and rejects conflicting edits", async () => {
    const t = await setup();
    let p = await analyze(t);
    const file = p.files.find((f) => f.name === "图需.json");
    const plan = structuredClone(p.plan);
    plan.style = "暖色";
    await t.call("file.edit", {
      fileId: file.id,
      expectedVersion: file.versions.at(-1).id,
      content: JSON.stringify(plan),
    });
    await expect(
      t.call("task.confirmPlan", { signature: p.planSignature }),
    ).rejects.toThrow("方案已更新");
    await expect(
      t.call("file.edit", {
        fileId: file.id,
        expectedVersion: file.versions.at(-1).id,
        content: JSON.stringify(plan),
      }),
    ).rejects.toThrow("文件已更新");
    await expect(
      t.call("file.edit", {
        fileId: p.files.find((f) => f.kind === "original").id,
        content: "overwrite",
      }),
    ).rejects.toThrow("只能修改");
    expect(t.f.counts().imageCount).toBe(0);
  }, 30000);
  it("does not generate in documents-only mode even for explicit repair/retry", async () => {
    const t = await setup();
    let p = await analyze(t, "documents");
    await expect(
      t.call("task.confirmPlan", { signature: p.planSignature }),
    ).rejects.toThrow("不允许生图");
    await t.call("task.revise", {
      text: "改第三张",
      scope: "slot",
      slotIds: ["image-3"],
      generate: true,
    });
    p = await t.wait();
    expect(p.run.state).toBe("documents_ready");
    expect(t.f.counts().imageCount).toBe(0);
  }, 30000);
  it("requires reconfirmation and a new representative image after global style changes", async () => {
    const t = await setup();
    let p = await batch(t);
    const before = p.signatures;
    await t.call("task.revise", {
      text: "整套暖色风格",
      scope: "global",
      generate: false,
    });
    p = await t.wait();
    expect(p.run.affected).toHaveLength(6);
    for (const id of Object.keys(before))
      expect(p.signatures[id]).not.toBe(before[id]);
    expect(t.f.counts().imageCount).toBe(6);
    await t.call("task.confirmPlan", { signature: p.planSignature });
    p = await t.wait();
    expect(t.f.counts().imageCount).toBe(7);
    expect(p.run.state).toBe("awaiting_sample");
  }, 30000);
  it("reuses content and parse/analysis cache without approvals, image versions or duplicated reads", async () => {
    const t = await setup();
    let p = await batch(t);
    const count = t.f.counts().readCount;
    const next = await t.call("project.reuse");
    expect(next.run.approvals).toHaveLength(0);
    expect(next.run.jobs).toHaveLength(0);
    expect(next.planIssues).toEqual([]);
    await t.s.call("task.submit", {
      projectId: next.id,
      text: "再做节日商品图",
    });
    await t.s.runner.idle(next.id);
    expect(t.f.counts().readCount).toBe(count);
    const reused = await t.s.call("project.get", { projectId: next.id });
    expect(reused.run.state).toBe("awaiting_plan");
  }, 30000);
  it("recovers unknown requests without resubmission and keeps successful jobs when reopened", async () => {
    const t = await setup();
    let p = await sample(t);
    p = await t.s.store.get(t.id);
    p.run.jobs[0].status = "submitting";
    p.run.jobs[0].fileId = undefined;
    p.run.state = "sampling";
    await t.s.store.save(p);
    await t.s.recover();
    p = await t.get();
    expect(p.run.state).toBe("paused");
    expect(p.run.jobs[0].status).toBe("unknown");
    await t.call("task.resume");
    p = await t.wait();
    expect(t.f.counts().imageCount).toBe(1);
    await t.call("task.reconcile", { jobId: p.run.jobs[0].id });
    p = await t.wait();
    expect(p.run.jobs[0].status).toBe("completed");
    expect(t.f.counts().imageCount).toBe(1);
  }, 30000);
  it("archives library versions, pins references, skips skill scripts, and verifies project archive hashes", async () => {
    const t = await setup();
    const item = await t.call("library.save", {
      type: "skills",
      name: "Skill",
      text: "保留产品结构",
      uploads: [
        {
          name: "unsafe.js",
          data: Buffer.from("throw Error()").toString("base64"),
        },
      ],
    });
    await t.call("library.apply", { id: item.id, version: 1 });
    let p = await t.get();
    expect(p.files.some((f) => f.name.endsWith("unsafe.js"))).toBe(false);
    const second = await t.call("library.save", {
      id: item.id,
      type: "skills",
      name: "Skill",
      text: "新版规则",
    });
    expect(second.version).toBe(2);
    p = await t.get();
    expect(p.bindings[0].version).toBe(1);
    const pack = await t.call("project.export");
    const imported = await t.s.call("workspace.import", { data: pack.data });
    expect(imported.id).not.toBe(p.id);
    expect(imported.run.approvals).toHaveLength(0);
    expect(imported.files.length).toBe(p.files.length);
  }, 30000);
});

  it('reads exact document text locally and batches five source images into two vision requests', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twin-workflow-test-'));
    roots.push(root);
    const f = await fixture(), exact = '逐字文案：丝绒绿色 · 不增添任何性能承诺';
    const s = createWorkflowService({ profile: root, ...f, parse: async (bytes,name) => ({ content: name.endsWith('.pdf') ? exact : bytes.toString('utf8'), images: name.endsWith('.pdf') ? Array.from({length:5},(_,i)=>({bytes:f.bytes,name:`产品视角 ${i+1}`})) : [], warnings:[],locations:[] }) });
    services.push(s); await s.call('settings.save',settings);
    const p=await s.call('project.create',{name:'资料请求减量验收'}), projectId=p.id;
    await s.call('files.import',{projectId,role:'product',files:[{name:'产品.pdf',data:Buffer.from('local parser fixture').toString('base64')}]});
    await s.call('files.import',{projectId,role:'requirements',files:[{name:'图需.md',data:Buffer.from('六张图，128 × 128，中文，无字').toString('base64')}]});
    await s.call('task.submit',{projectId,text:'制作六张图'}); await s.runner.idle(projectId);
    expect((await s.call('project.get',{projectId})).run.state).toBe('awaiting_plan');
    const reads=f.calls.filter(c=>c.payload.prompt.startsWith('按原文'));
    expect(reads.map(c=>c.payload.images.length)).toEqual([4,1]);
    expect(f.calls.find(c=>c.payload.prompt.startsWith('任务：')).payload.prompt).toContain(exact);
  });
