import { describe, it, expect, afterEach } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
const require = createRequire(import.meta.url);
const { createWorkflowService } = require("../desktop/workflow-service.cjs");
const { fixture, settings } = require("../desktop/workflow-fixture.cjs");
const items = [];
afterEach(async () => {
  for (const { service, root } of items.splice(0)) {
    await service.close();
    if (
      !path
        .resolve(root)
        .startsWith(path.join(os.tmpdir(), "twin-library-test-"))
    )
      throw Error("unsafe cleanup");
    await fs.rm(root, { recursive: true, force: true });
  }
});
async function setup(extra = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "twin-library-test-")),
    f = await fixture(),
    service = createWorkflowService({ profile: root, ...f, ...extra });
  items.push({ service, root });
  await service.call("settings.save", settings);
  const p = await service.call("project.create", { name: "资料复用验收" });
  return {
    root,
    f,
    service,
    id: p.id,
    call: (action, input = {}) =>
      service.call(action, { projectId: p.id, ...input }),
  };
}
const file = (name, text, group = "reference") => ({
  name,
  data: Buffer.from(text).toString("base64"),
  group,
});
describe("restored library operations", () => {
  it("previews actual document text once per immutable file and preserves downloadable original bytes", async () => {
    let parses = 0;
    const t = await setup({
      parse: async (bytes) => {
        parses++;
        return { content: bytes.toString(), images: [], warnings: [] };
      },
    });
    const item = await t.call("library.save", {
      type: "brands",
      name: "文档预览",
      uploads: [file("手册.docx", "源文件中的品牌规则", "manual")],
    });
    const input = {
      id: item.id,
      version: item.version,
      fileId: item.files[0].id,
    };
    const results = await Promise.all([
      t.call("library.read", input),
      t.call("library.read", input),
    ]);
    expect(results.every((r) => r.content === "源文件中的品牌规则")).toBe(true);
    expect(parses).toBe(1);
    const original = await t.call("library.read", { ...input, download: true });
    expect(Buffer.from(original.data, "base64").toString()).toBe(
      "源文件中的品牌规则",
    );
  });
  it("keeps separate library bindings for identical source bytes and captures the project brand with resources", async () => {
    const t = await setup();
    const a = await t.call("library.save", {
        type: "assets",
        name: "A",
        uploads: [{ name: "A.png", data: t.f.bytes.toString("base64") }],
      }),
      b = await t.call("library.save", {
        type: "assets",
        name: "B",
        uploads: [{ name: "B.png", data: t.f.bytes.toString("base64") }],
      });
    await t.call("library.apply", { id: a.id, version: 1 });
    await t.call("library.apply", { id: b.id, version: 1 });
    const p = await t.call("project.get");
    expect(
      p.files.filter((f) => f.binding && f.mime === "image/png"),
    ).toHaveLength(2);
    const brand = await t.call("library.save", {
      type: "brands",
      name: "品牌",
      metadata: { layout: "留白" },
      uploads: [file("规范.md", "原件", "manual")],
    });
    await t.call("library.apply", { id: brand.id, version: 1 });
    const refs = await t.call("library.references", { id: brand.id });
    expect(refs[0]).toMatchObject({ projectId: t.id, version: 1 });
    const captured = await t.call("library.captureBrand");
    expect(captured.id).not.toBe(brand.id);
    expect(captured.files).toEqual(brand.files);
    expect(captured.metadata.layout).toBe("留白");
  });
  it("imports original images, previews real pixels, exports identical originals and copies a pinned version into a project", async () => {
    const t = await setup();
    const item = await t.call("library.save", {
      type: "assets",
      name: "产品图",
      category: "产品",
      tags: "绿色，户外",
      metadata: { folder: "产品/绿色" },
      uploads: [{ name: "产品.png", data: t.f.bytes.toString("base64") }],
    });
    const preview = await t.call("library.read", {
      id: item.id,
      fileId: item.files[0].id,
    });
    expect(preview.source).toMatch(/^data:image\/png/);
    const exported = unzipSync(
      Buffer.from(
        (await t.call("library.export", { ids: [item.id] })).data,
        "base64",
      ),
    );
    expect(Buffer.from(Object.values(exported)[0])).toEqual(t.f.bytes);
    const p = await t.call("library.apply", { id: item.id, version: 1 });
    const original = p.files.find((f) => f.binding?.id === item.id);
    expect(await t.service.store.bytes(original)).toEqual(t.f.bytes);
    await t.call("library.save", {
      ...item,
      expectedVersion: 1,
      name: "更新名称",
    });
    expect((await t.call("project.get")).bindings[0].version).toBe(1);
  });
  it("rejects stale edits and serializes competing writes without losing data", async () => {
    const t = await setup();
    const item = await t.call("library.save", {
      type: "prompts",
      name: "提示",
      text: "原提示",
    });
    const results = await Promise.allSettled([
      t.call("library.save", { ...item, expectedVersion: 1, text: "修订 A" }),
      t.call("library.save", { ...item, expectedVersion: 1, text: "修订 B" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await t.call("library.list")).toHaveLength(2);
  });
  it("restores files from a selected historical version and duplicates brands with their original resources", async () => {
    const t = await setup();
    const first = await t.call("library.save", {
      type: "brands",
      name: "品牌",
      metadata: { layout: "留白", colors: "#0066d6" },
      uploads: [
        file("规范.md", "保持留白", "manual"),
        file("字体.ttf", "font", "font"),
      ],
    });
    await t.call("library.save", {
      ...first,
      expectedVersion: 1,
      keepFileIds: [],
    });
    const restored = await t.call("library.save", {
      ...first,
      expectedVersion: 2,
      restoreVersion: 1,
    });
    expect(restored.files).toHaveLength(2);
    const copy = await t.call("library.duplicate", { id: first.id });
    expect(copy.id).not.toBe(first.id);
    expect(copy.files).toEqual(restored.files);
    expect(copy.metadata.colors).toBe("#0066d6");
  });
  it("imports old 0.1.75 prompt exports, skips duplicates and rejects a malformed batch atomically", async () => {
    const t = await setup();
    const data = {
      format: "twin-stars-prompts",
      version: 1,
      entries: [
        {
          title: "户外模板",
          prompt: "真实摄影",
          negativePrompt: "不要变形",
          kind: "template",
          favorite: true,
          tags: ["户外"],
          sourceTool: "原版收藏",
          notes: "保持产品",
        },
      ],
    };
    expect(
      await t.call("library.import", {
        type: "prompts",
        text: JSON.stringify(data),
      }),
    ).toEqual({ imported: 1, skipped: 0 });
    expect(
      await t.call("library.import", {
        type: "prompts",
        text: JSON.stringify(data),
      }),
    ).toEqual({ imported: 0, skipped: 1 });
    const row = (await t.call("library.list"))[0];
    expect(row.metadata).toMatchObject({
      kind: "template",
      favorite: true,
      negativePrompt: "不要变形",
      notes: "保持产品",
    });
    await expect(
      t.call("library.import", {
        type: "prompts",
        text: JSON.stringify([
          { title: "有效", prompt: "新内容" },
          { title: "无正文" },
        ]),
      }),
    ).rejects.toThrow();
    expect(await t.call("library.list")).toHaveLength(1);
    const md = Buffer.from(
      (await t.call("library.export", { ids: [row.id], format: "md" })).data,
      "base64",
    ).toString();
    expect(md).toContain("不要变形");
  });
  it("round trips a library backup with attachments and keeps archive/trash recoverable", async () => {
    const t = await setup();
    const item = await t.call("library.save", {
      type: "brands",
      name: "品牌",
      uploads: [file("manual.md", "exact original", "manual")],
      metadata: { layout: "留白" },
    });
    const pack = await t.call("library.export", {
      ids: [item.id],
      format: "json",
    });
    await t.call("library.status", { ids: [item.id], status: "deleted" });
    await expect(
      t.call("library.apply", { id: item.id, version: 1 }),
    ).rejects.toThrow("不可用");
    await t.call("library.status", { ids: [item.id], status: "active" });
    await t.call("library.import", {
      type: "brands",
      text: Buffer.from(pack.data, "base64").toString(),
    });
    const rows = await t.call("library.list");
    expect(rows).toHaveLength(2);
    expect(rows[1].files[0].group).toBe("manual");
    expect((await t.service.store.bytes(rows[1].files[0])).toString()).toBe(
      "exact original",
    );
  });
  it("applies a new brand with impact checking, supersedes old rules and preserves historical approval records", async () => {
    const t = await setup();
    const old = await t.call("library.save", {
      type: "brands",
      name: "旧品牌",
      metadata: { layout: "旧版规则" },
    });
    await t.call("library.apply", { id: old.id, version: 1 });
    const p = await t.service.store.get(t.id);
    p.run.approvals.push({ id: "historical", kind: "plan", signature: "old" });
    await t.service.store.save(p);
    const next = await t.call("library.save", {
      type: "brands",
      name: "新品牌",
      metadata: { layout: "新版规则" },
    });
    const impact = await t.call("library.previewApply", {
      id: next.id,
      version: 1,
    });
    expect(impact.beforeText).toContain("旧版规则");
    await t.call("project.rename", { name: "更名" });
    await expect(
      t.call("library.apply", {
        id: next.id,
        version: 1,
        expectedRevision: impact.revision,
      }),
    ).rejects.toThrow("重新预览");
    const fresh = await t.call("library.previewApply", {
      id: next.id,
      version: 1,
    });
    const applied = await t.call("library.apply", {
      id: next.id,
      version: 1,
      expectedRevision: fresh.revision,
      expectedLibraryVersion: 1,
    });
    expect(applied.bindings.filter((b) => b.type === "brands")).toHaveLength(1);
    expect(applied.files.find((f) => f.binding?.id === old.id).superseded).toBe(
      true,
    );
    expect(applied.run.approvals[0].id).toBe("historical");
    expect(applied.run.state).toBe("awaiting_input");
  });
  it("writes category/folder settings and applies a version-checked batch metadata update", async () => {
    const t = await setup();
    await t.call("library.organize", {
      type: "assets",
      kind: "folders",
      name: "产品/绿色",
    });
    expect((await t.call("library.options"))["assets.folders"]).toEqual([
      "产品/绿色",
    ]);
    const a = await t.call("library.save", {
        type: "assets",
        name: "A",
        text: "资料",
      }),
      b = await t.call("library.save", {
        type: "assets",
        name: "B",
        text: "资料",
      });
    const result = await t.call("library.batchEdit", {
      items: [a, b].map((i) => ({ id: i.id, version: i.version })),
      category: "户外",
      folder: "产品/绿色",
      tags: "新品",
    });
    expect(
      result.every(
        (i) => i.category === "户外" && i.metadata.folder === "产品/绿色",
      ),
    ).toBe(true);
    await expect(
      t.call("library.batchEdit", {
        items: [
          { id: a.id, version: 1 },
          { id: b.id, version: 2 },
        ],
        category: "错误",
      }),
    ).rejects.toThrow("更新");
    expect(await t.call("library.list")).toHaveLength(4);
  });
  it("collects, renames and recovers project materials without overwriting original bytes", async () => {
    const t = await setup();
    await t.call("files.import", {
      role: "product",
      files: [{ name: "产品.png", data: t.f.bytes.toString("base64") }],
    });
    const p = await t.call("project.get"),
      f = p.files.find((f) => f.kind === "original");
    await t.call("file.metadata", {
      fileId: f.id,
      label: "产品主图",
      status: "archived",
    });
    await expect(
      t.call("library.save", { type: "assets", name: "收藏", fileIds: [f.id] }),
    ).rejects.toThrow("不可用");
    await t.call("file.metadata", { fileId: f.id, status: "active" });
    const item = await t.call("library.save", {
      type: "assets",
      name: "收藏",
      fileIds: [f.id],
    });
    expect(item.metadata.sourceProjectName).toBe("资料复用验收");
    expect(await t.service.store.bytes(item.files[0])).toEqual(t.f.bytes);
    const exported = unzipSync(
      Buffer.from(
        (await t.call("files.export", { fileIds: [f.id] })).data,
        "base64",
      ),
    );
    expect(Object.keys(exported)[0]).toContain("产品主图");
    expect(Buffer.from(Object.values(exported)[0])).toEqual(t.f.bytes);
  });
  it("summarizes actual manual text and image pixels into a preview without changing saved rules", async () => {
    const calls = [];
    const f = await fixture();
    const t = await setup({
      parse: async () => ({
        content: "第 1 页：主色蓝色",
        images: [{ name: "第 1 页", bytes: f.bytes }],
        warnings: [],
      }),
      models: {
        invoke: async (arg) => {
          calls.push(arg);
          return {
            text: arg.payload.prompt.startsWith("整理")
              ? JSON.stringify({
                  layout: "留白 20%",
                  colors: "#0066d6",
                  warnings: [],
                })
              : "来源：手册第 1 页，蓝色。",
          };
        },
      },
    });
    const model = (await t.call("workspace.list")).settings.models.find((m) =>
      m.capabilities.includes("vision"),
    );
    const item = await t.call("library.save", {
      type: "brands",
      name: "品牌",
      metadata: { layout: "用户原有规则" },
      uploads: [file("手册.md", "manual", "manual")],
    });
    const summary = await t.call("library.summarize", {
      id: item.id,
      version: 1,
      modelId: model.id,
    });
    expect(summary.sources[0].version).toBe(item.files[0].versions[0].id);
    expect(
      calls.some((c) =>
        c.payload.images?.[0].startsWith("data:image/png;base64,"),
      ),
    ).toBe(true);
    expect((await t.call("library.list"))[0].metadata.layout).toBe(
      "用户原有规则",
    );
    expect(summary.layout).toBe("留白 20%");
  });
});
