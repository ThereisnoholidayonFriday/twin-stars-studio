import { afterEach, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  modelDefaults,
  canReadSources,
  roleModel,
} from "../server/modelRoles.mjs";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const plan = { ...settings.models[0], id: "planner", modelId: "gpt-6.2-astra" };
const visual = { ...plan, id: "reader", modelId: "mimo-v2.6-flash" };
const ocr = { ...plan, id: "ocr", modelId: "glm-ocr", capabilities: ["ocr"] };
const opened = [];
afterEach(async () => {
  for (const { root, service } of opened.splice(0)) {
    await service.close();
    if (!path.resolve(root).startsWith(path.join(os.tmpdir(), "twin-roles-")))
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
it("allows OCR in the combined optional role without granting it vision or planning", () => {
  expect(canReadSources(ocr)).toBe(true);
  expect(canReadSources({ ...plan, modelId: "gpt-image-2.6-sunburst" })).toBe(
    false,
  );
  const configs = { analysis: plan, reading: ocr };
  expect(roleModel(configs, "ocr")).toBe(ocr);
  expect(roleModel(configs, "vision")).toBe(plan);
  expect(roleModel(configs, "reading")).toBe(plan);
  expect(
    modelDefaults({ analysis: "p", vision: "v", ocr: "o", image: "i" }),
  ).toEqual({ analysis: "p", reading: "o", image: "i" });
  expect(modelDefaults({ analysis: "p", reading: "", ocr: "o" }).reading).toBe(
    "",
  );
});
async function setup(reader, planner = plan) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-roles-"));
  const f = await fixture();
  const calls = [];
  const models = {
    ...f.models,
    async invoke(request) {
      calls.push(request);
      if (request.action === "ocr")
        return { ok: true, text: "六张绿色商品图，128 × 128，无图内文字。" };
      return f.models.invoke(request);
    },
  };
  const service = createWorkflowService({ profile: root, ...f, models });
  opened.push({ root, service });
  const config = {
    models: [planner, visual, ocr, settings.models[1]],
    defaults: {
      analysis: planner.id,
      image: settings.models[1].id,
      reading: reader?.id || "",
    },
  };
  await service.call("settings.save", config);
  const p = await service.call("project.create", { name: "三项分工验收" });
  const call = (action, input = {}) =>
    service.call(action, { projectId: p.id, ...input });
  for (const [role, name] of [
    ["product", "产品.png"],
    ["requirements", "扫描要求.png"],
  ])
    await call("files.import", {
      role,
      files: [{ name, data: f.bytes.toString("base64") }],
    });
  const wait = async () => {
    await service.runner.idle(p.id);
    return call("project.get");
  };
  return { service, call, wait, calls, config };
}
it.each([null, visual, ocr])(
  "coordinates reading, planning, generation and actual image review with optional reader %j",
  async (reader) => {
    const t = await setup(reader);
    await t.call("task.submit", { text: "制作六张商品图" });
    let p = await t.wait();
    expect(p.run.state).toBe("awaiting_plan");
    expect(Object.keys(p.run.modelConfigs).sort()).toEqual([
      "analysis",
      "image",
      "reading",
    ]);
    const readings = t.calls.filter((c) =>
      c.payload.prompt?.startsWith("按原文"),
    );
    expect(readings.length).toBeGreaterThan(0);
    expect(
      readings.every(
        (c) => c.model.id === (reader === visual ? visual.id : plan.id),
      ),
    ).toBe(true);
    expect(t.calls.filter((c) => c.action === "ocr")).toHaveLength(
      reader === ocr ? 1 : 0,
    );
    expect(
      t.calls.find((c) => c.payload.prompt?.startsWith("任务：")).model.id,
    ).toBe(plan.id);
    await t.call("task.confirmPlan", { signature: p.planSignature });
    p = await t.wait();
    expect(p.run.state).toBe("awaiting_sample");
    expect(t.calls.find((c) => c.action === "image").model.id).toBe(
      settings.models[1].id,
    );
    expect(
      t.calls.find((c) => c.payload.prompt?.startsWith("第一张是待复核")).model
        .id,
    ).toBe(reader === visual ? visual.id : plan.id);
    const frozen = structuredClone(p.run.modelConfigs);
    await t.call("settings.save", {
      ...t.config,
      defaults: { ...t.config.defaults, reading: reader ? "" : ocr.id },
    });
    expect((await t.call("project.get")).run.modelConfigs).toEqual(frozen);
  },
);
it("fails before any remote call when OCR is paired with a text-only planner for product images", async () => {
  const t = await setup(ocr, { ...plan, modelId: "glm-5" });
  await t.call("task.submit", { text: "制作六张商品图" });
  const p = await t.wait();
  expect(p.run.state).toBe("failed");
  expect(p.run.error).toContain("OCR 仅负责文档文字识别");
  expect(t.calls).toHaveLength(0);
});
it("sends an existing project's next message to the newly saved planner, retaining plan and uploads", async () => {
  const t = await setup(ocr);
  await t.call("task.submit", { text: "制作六张商品图" });
  const before = await t.wait();
  await t.call("settings.save", { ...t.config, defaults: { ...t.config.defaults, analysis: visual.id } });
  await t.call("task.message", { text: "你好", analysisModelId: plan.id });
  const after = await t.wait();
  expect(t.calls.at(-1).model.id).toBe(visual.id);
  expect(after.plan).toEqual(before.plan);
  expect(after.files.filter(f => f.kind === "original")).toEqual(before.files.filter(f => f.kind === "original"));
  expect(after.run.modelConfigs).toEqual(before.run.modelConfigs);
});
it("preserves historical snapshots while using current defaults for old projects and stale composer input", async () => {
  const t = await setup(ocr);
  const legacy = {
    run: {
      modelIds: {},
      modelConfigs: {
        analysis: plan,
        vision: visual,
        ocr,
        image: settings.models[1],
      },
    },
  };
  const before = structuredClone(legacy);
  expect((await t.service.runner.configuration(legacy, "vision")).id).toBe(
    plan.id,
  );
  expect(legacy).toEqual(before);
  await t.call("task.submit", {
    text: "制作六张商品图",
    analysisModelId: visual.id,
  });
  let p = await t.wait();
  expect(p.run.modelConfigs.analysis.id).toBe(plan.id);
  await t.call("task.confirmPlan", { signature: p.planSignature });
  p = await t.wait();
  expect(p.run.state).toBe("awaiting_sample");
  expect(
    t.calls.find((c) => c.payload.prompt?.startsWith("第一张是待复核")).model
      .id,
  ).toBe(plan.id);
});
