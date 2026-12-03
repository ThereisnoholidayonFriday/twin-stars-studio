import { it, expect, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  createSemanticIndex,
  chunks,
} = require("../desktop/semantic-index.cjs");
const { createFolderReader } = require("../desktop/folder-reader.cjs");
const encoder = require("../desktop/semantic-encoder.cjs");
const dirs = [],
  services = [];
async function temp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "twin-semantic-"));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  for (const s of services.splice(0)) await s.close();
  for (const d of dirs.splice(0))
    await fs.rm(d, { recursive: true, force: true });
  vi.restoreAllMocks();
});
async function ready(s, id) {
  for (let i = 0; i < 600; i++) {
    const status = await s.status(id);
    if (status.state === "error") throw Error(status.error);
    if (status.state === "ready") return status;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error("Semantic index timed out");
}
const vector = () => Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0));
it("chunks preserve PDF page and OCR locations and bound overlap", () => {
  const result = chunks([
    {
      path: "a.pdf",
      version: "1",
      text: "甲".repeat(600) + "乙".repeat(600),
      locations: [
        { offset: 0, end: 600, page: 1, label: "第1页" },
        { offset: 600, end: 1200, page: 2, label: "第2页", ocr: true },
      ],
    },
  ]);
  expect(result.chunks.length).toBe(4);
  expect(
    result.chunks.every(
      (c) =>
        c.text.length <= 440 &&
        !(c.text.includes("甲") && c.text.includes("乙")),
    ),
  ).toBe(true);
  expect(result.chunks.at(-1)).toMatchObject({
    page: 2,
    ocr: true,
    location: "第2页",
  });
});
it("reuses persisted vectors, rebuilds changed chunks, and invalidates model versions", async () => {
  const profile = await temp();
  let entries = [
    { path: "a.txt", version: "1", text: "产品保修一年" },
    { path: "b.txt", version: "1", text: "颜色为蓝色" },
  ];
  const embed = vi.fn(async (texts) => texts.map(vector));
  const options = {
    check: async () => {},
    entries: async () => entries,
    embed,
    modelKey: "test1",
  };
  let s = createSemanticIndex(profile, options);
  services.push(s);
  await s.start("g");
  await ready(s, "g");
  expect(embed).toHaveBeenCalledOnce();
  await s.close();
  services.pop();
  s = createSemanticIndex(profile, options);
  services.push(s);
  await s.start("g");
  await ready(s, "g");
  expect(embed).toHaveBeenCalledOnce();
  entries = [{ ...entries[0], version: "2", text: "产品保修三年" }, entries[1]];
  const found = await s.search("g", "保修", "all");
  expect(JSON.stringify(found)).not.toContain("产品保修一年");
  await ready(s, "g");
  expect(embed.mock.calls.filter((c) => c[1] !== true).at(-1)[0]).toEqual([
    "产品保修三年",
  ]);
  await s.close();
  services.pop();
  s = createSemanticIndex(profile, { ...options, modelKey: "test2" });
  services.push(s);
  expect((await s.status("g")).processed).toBe(0);
});
it("pause persists; revoke during inference cannot write results back", async () => {
  const profile = await temp();
  let allowed = true,
    release;
  const hold = new Promise((r) => (release = r));
  const entered = vi.fn();
  const s = createSemanticIndex(profile, {
    check: async () => {
      if (!allowed) throw Error("revoked");
    },
    entries: async () => [{ path: "a.txt", version: "1", text: "资料" }],
    embed: async (texts) => {
      entered();
      await hold;
      return texts.map(vector);
    },
  });
  services.push(s);
  await s.pause("g");
  expect((await s.start("g")).state).toBe("paused");
  await s.start("g", true);
  while (!entered.mock.calls.length) await new Promise((r) => setTimeout(r, 5));
  allowed = false;
  const revoking = s.revoke("g");
  release();
  await revoking;
  await expect(
    fs.stat(path.join(profile, "folder-semantic", "g.json")),
  ).rejects.toThrow();
  await expect(s.search("g", "资料")).rejects.toThrow("revoked");
});
it("real offline encoder retrieves Chinese paraphrases without shared query words", async () => {
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(Error("Network forbidden"));
  const profile = await temp();
  const s = createSemanticIndex(profile, {
    check: async () => {},
    entries: async () => [
      {
        path: "售后.txt",
        version: "1",
        text: "本产品一年内出现质量故障，厂家提供免费维修服务。",
      },
      {
        path: "设计.txt",
        version: "1",
        text: "品牌视觉使用浅灰背景和圆角，产品摄影需要自然光。",
      },
      {
        path: "运输.txt",
        version: "1",
        text: "快递运费按照包裹重量计算，支持送货上门。",
      },
    ],
  });
  services.push(s);
  await s.start("g");
  await ready(s, "g");
  const r = await s.search("g", "坏了修理要钱吗");
  expect(r.matches[0].path).toBe("售后.txt");
  expect(r.matches[0].score).toBeGreaterThan(r.matches[1].score);
  expect(network).not.toHaveBeenCalled();
}, 60000);
it("folder tool enforces live versions and scope for semantic hits", async () => {
  const dir = await temp(),
    profile = await temp();
  await fs.writeFile(
    path.join(dir, "产品.txt"),
    "型号 AB-420。质保一年，免费维修。",
  );
  const s = createFolderReader(profile);
  services.push(s);
  const g = await s.grant(dir, "p");
  await s.manage(g.id, { action: "semantic_start", scope: "p" });
  for (let i = 0; i < 600; i++) {
    const st = await s.manage(g.id, { action: "status", scope: "p" });
    if (st.semantic.state === "ready") break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const r = await s.tool(
    g.id,
    { tool: "search_semantic", query: "AB-420" },
    "p",
  );
  expect(r.matches[0].snippet).toContain("AB-420");
  await expect(
    s.tool(g.id, { tool: "search_semantic", query: "质保" }, "other"),
  ).rejects.toThrow("尚未关联");
  await s.manage(g.id, { action: "pause", scope: "p" });
  await fs.writeFile(
    path.join(dir, "产品.txt"),
    "型号 AB-421。保修政策已更新。",
  );
  const changed = await s.tool(
    g.id,
    { tool: "search_semantic", query: "坏了修理要钱吗" },
    "p",
  );
  expect(changed.matches.every((h) => !h.snippet?.includes("免费维修"))).toBe(
    true,
  );
  await s.manage(g.id, { action: "revoke", scope: "p" });
  await expect(
    fs.stat(path.join(profile, "folder-semantic", g.id + ".json")),
  ).rejects.toThrow();
}, 60000);
