import { describe, it, expect, afterEach } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const opened = [];
async function setup(extra = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-settings-test-"));
  const service = createWorkflowService({
    profile: root,
    ...(await fixture()),
    ...extra,
  });
  opened.push({ root, service });
  await service.call("settings.save", settings);
  return service;
}
afterEach(async () => {
  for (const { root, service } of opened.splice(0)) {
    await service.close();
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-settings-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
const upload = (name, text) => ({
  name,
  data: Buffer.from(text).toString("base64"),
});
const skill = (body = "保留产品结构") =>
  `---\nname: product-rules\ndescription: >\n  产品结构保护与构图规则。\n---\n# 产品规则\n${body}`;
describe("Skill installation and model draft settings", () => {
  it("persists custom model groups and keeps credentials, routing and project model snapshots intact", async () => {
    const service = await setup();
    const before = (await service.call("workspace.list")).settings;
    let project = await service.call("project.create", {
      name: "分组隔离验收",
    });
    project = await service.call("project.models", { projectId: project.id, models: before.defaults });
    expect(project.run.modelConfigs.analysis).toBeTruthy();
    const modelGroups = [
      { id: "work", name: "日常工作" },
      { id: "visual", name: "视觉制作" },
    ];
    await service.call("settings.groups", { modelGroups });
    await service.call("settings.groups", {
      assignments: [{ id: before.models[0].id, groupId: "work" }],
    });
    let current = (await service.call("workspace.list")).settings;
    expect(current.models[0]).toEqual({ ...before.models[0], groupId: "work" });
    expect(current.defaults).toEqual(before.defaults);
    expect(current.modelGroups).toEqual(modelGroups);
    expect(
      (await service.call("project.get", { projectId: project.id }))
        .run.modelConfigs,
    ).toEqual(project.run.modelConfigs);
    await service.call("settings.groups", {
      modelGroups: [{ id: "work", name: "常用模型" }],
    });
    current = (await service.call("workspace.list")).settings;
    expect(current.modelGroups[0].name).toBe("常用模型");
    expect(current.models[0].groupId).toBe("work");
    // Older settings clients omit grouping metadata; their saves must not erase it.
    const legacy = {
      ...before,
      models: before.models.map(({ groupId, ...m }) => m),
    };
    delete legacy.modelGroups;
    await service.call("settings.save", legacy);
    current = (await service.call("workspace.list")).settings;
    expect(current.models[0].groupId).toBe("work");
    expect(current.modelGroups[0].name).toBe("常用模型");
    await service.call("settings.groups", { modelGroups: [] });
    current = (await service.call("workspace.list")).settings;
    expect(current.models).toHaveLength(before.models.length);
    expect(current.models.every((m) => m.groupId === "")).toBe(true);
    expect(current.defaults).toEqual(before.defaults);
  });
  it("rejects invalid groups and assignments without altering saved configuration", async () => {
    const service = await setup();
    const before = (await service.call("workspace.list")).settings;
    for (const modelGroups of [
      [{ id: "one", name: "" }],
      [
        { id: "one", name: "group" },
        { id: "two", name: " GROUP " },
      ],
      [{ id: "../bad", name: "Bad" }],
      [{ id: "one", name: "a".repeat(61) }],
    ])
      await expect(
        service.call("settings.groups", { modelGroups }),
      ).rejects.toThrow();
    await expect(
      service.call("settings.groups", {
        assignments: [{ id: before.models[0].id, groupId: "missing" }],
      }),
    ).rejects.toThrow();
    expect((await service.call("workspace.list")).settings).toEqual(before);
  });
  it("installs a folder with relative resources and upgrades in place without changing project bindings", async () => {
    const service = await setup();
    const first = await service.call("library.installSkill", {
      uploads: [
        upload("product/SKILL.md", skill()),
        upload("product/references/layout.md", "留白规则"),
        upload("product/scripts/do.js", "throw Error('must not run')"),
      ],
    });
    expect(first.files.map((f) => f.name)).toEqual([
      "SKILL.md",
      "references/layout.md",
      "scripts/do.js",
    ]);
    expect(first.metadata.notes).toBe("产品结构保护与构图规则。");
    const project = await service.call("project.create", {
      name: "技能版本验收",
    });
    await service.call("library.apply", {
      projectId: project.id,
      id: first.id,
      version: 1,
    });
    const second = await service.call("library.installSkill", {
      uploads: [upload("SKILL.md", skill("新版构图"))],
    });
    expect(second.id).toBe(first.id);
    expect(second.version).toBe(2);
    expect(second.files).toHaveLength(1);
    const p = await service.call("project.get", { projectId: project.id });
    expect(p.bindings[0].version).toBe(1);
    expect(p.files.some((f) => f.name.endsWith("do.js"))).toBe(false);
    expect(p.files.some((f) => f.name.endsWith("layout.md"))).toBe(true);
  });
  it("installs ZIP with intact SKILL.md and bundled reference bytes", async () => {
    const service = await setup();
    const archive = zipSync({
      "my-skill/SKILL.md": strToU8(skill()),
      "my-skill/references/style.md": strToU8("真实参考正文"),
    });
    const item = await service.call("library.installSkill", {
      archive: {
        name: "skill.zip",
        data: Buffer.from(archive).toString("base64"),
      },
    });
    const file = item.files.find((f) => f.name === "references/style.md");
    const result = await service.call("library.read", {
      id: item.id,
      version: 1,
      fileId: file.id,
    });
    expect(result.content).toBe("真实参考正文");
  });
  it("rejects missing entry points, ambiguous roots and traversal before saving", async () => {
    const service = await setup();
    for (const files of [
      [upload("README.md", "text")],
      [upload("a/SKILL.md", skill()), upload("b/SKILL.md", skill())],
      [upload("../SKILL.md", skill())],
      [upload("SKILL.md", "")],
    ]) {
      await expect(
        service.call("library.installSkill", { uploads: files }),
      ).rejects.toThrow();
    }
    const archive = zipSync({ "../SKILL.md": strToU8(skill()) });
    await expect(
      service.call("library.installSkill", {
        archive: { data: Buffer.from(archive).toString("base64") },
      }),
    ).rejects.toThrow();
    expect(await service.call("library.list")).toEqual([]);
  });
  it("checks unsaved model drafts without persisting changes or sending generation requests", async () => {
    const requests = [];
    const service = await setup({
      credentials: {
        list: async () => [
          {
            id: "draft-model",
            baseUrl: "https://models.example/v1",
            key: "fixture-secret",
          },
        ],
      },
      probeForward: async (request) => {
        requests.push(request);
        return {
          ok: true,
          models: [{ id: "example-model", name: "Example" }],
          elapsedMs: 12,
        };
      },
    });
    const before = (await service.call("workspace.list")).settings;
    const config = {
      id: "draft-model",
      baseUrl: "https://models.example/v1",
      modelId: "example-model",
      protocol: "openai",
    };
    const result = await service.call("settings.probe", {
      config,
      kind: "models",
    });
    expect(result.models[0].id).toBe("example-model");
    expect(requests[0].action).toBe("models");
    expect(requests[0].token).toBe("fixture-secret");
    await service.call("settings.probe", {
      config: { ...config, baseUrl: "https://another.example/v1" },
      kind: "connection",
    });
    expect(requests[1].token).toBeUndefined();
    expect((await service.call("workspace.list")).settings).toEqual(before);
    expect(JSON.stringify(result)).not.toContain("fixture-secret");
  });
});
