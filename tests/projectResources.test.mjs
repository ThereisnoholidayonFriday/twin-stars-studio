import { it, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createFolderReader } from "../desktop/folder-reader.cjs";
import { createFolderService } from "../desktop/folder-service.cjs";
const readers = [],
  roots = [];
afterEach(async () => {
  for (const r of readers.splice(0)) await r.close();
  for (const root of roots.splice(0))
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
});
async function fixture(worker = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "studio-index-"));
  roots.push(root);
  const dir = path.join(root, "data"),
    profile = path.join(root, "profile");
  await fs.mkdir(dir);
  const reader = (worker ? createFolderService : createFolderReader)(profile);
  readers.push(reader);
  return { reader, root, dir, profile };
}
it("searches document contents, refreshes modified/deleted files, and survives restart with a paused index", async () => {
  const { reader, dir, profile } = await fixture();
  await fs.writeFile(path.join(dir, "a.txt"), "包装尺寸 42 × 18 cm");
  const g = await reader.grant(dir, "p");
  let result = await reader.tool(
    g.id,
    { tool: "search_content", query: "包装尺寸" },
    "p",
  );
  expect(result.matches[0]).toMatchObject({
    path: "a.txt",
    snippet: "包装尺寸 42 × 18 cm",
    stale: false,
  });
  const source = { path: "a.txt", version: result.matches[0].version };
  await reader.manage(g.id, { action: "pause", scope: "p" });
  const resumed = createFolderReader(profile);
  readers.push(resumed);
  expect(
    (await resumed.manage(g.id, { action: "status", scope: "p" })).paused,
  ).toBe(true);
  await fs.writeFile(path.join(dir, "a.txt"), "包装尺寸 84 × 36 cm，已更新");
  result = await resumed.tool(
    g.id,
    { tool: "search_content", query: "包装尺寸" },
    "p",
  );
  expect(result.matches[0].stale).toBe(true);
  expect(result.matches[0].snippet).toBe("");
  expect(
    (
      await resumed.tool(
        g.id,
        { tool: "validate_sources", sources: [source] },
        "p",
      )
    ).sources[0].valid,
  ).toBe(false);
  await resumed.manage(g.id, { action: "resume", scope: "p" });
  result = await resumed.tool(
    g.id,
    { tool: "search_content", query: "84" },
    "p",
  );
  expect(result.matches[0].snippet).toContain("84");
  await fs.unlink(path.join(dir, "a.txt"));
  expect(
    (
      await resumed.tool(
        g.id,
        { tool: "search_content", query: "包装尺寸" },
        "p",
      )
    ).matches,
  ).toEqual([]);
});
it("isolates directory grants by project and revokes disk indexes plus pending access", async () => {
  const { reader, dir, profile } = await fixture();
  await fs.writeFile(path.join(dir, "a.txt"), "项目资料正文");
  const a = await reader.grant(dir, "a"),
    b = await reader.grant(dir, "b");
  expect(a.id).not.toBe(b.id);
  await expect(
    reader.tool(a.id, { tool: "read_file", path: "a.txt" }, "b"),
  ).rejects.toThrow("尚未关联");
  await reader.tool(a.id, { tool: "search_content", query: "正文" }, "a");
  await reader.manage(a.id, { action: "revoke", scope: "a" });
  await expect(
    fs.stat(path.join(profile, "folder-index", a.id + ".json")),
  ).rejects.toThrow();
  await expect(
    reader.tool(a.id, { tool: "read_file", path: "a.txt" }, "a"),
  ).rejects.toThrow("尚未关联");
  expect(
    (await reader.tool(b.id, { tool: "read_file", path: "a.txt" }, "b")).text,
  ).toContain("正文");
  const resumed = createFolderReader(profile);
  readers.push(resumed);
  await expect(resumed.tool(a.id, { tool: "list_files" }, "a")).rejects.toThrow(
    "尚未关联",
  );
});
it("skips symlink escapes and shows unsupported-file failures without inventing content", async () => {
  const { reader, root, dir } = await fixture();
  await fs.mkdir(path.join(root, "outside"));
  await fs.writeFile(path.join(root, "outside", "secret.txt"), "不应检索到");
  await fs.symlink(
    path.join(root, "outside"),
    path.join(dir, "escape"),
    "junction",
  );
  await fs.writeFile(path.join(dir, "legacy.doc"), "scan");
  const g = await reader.grant(dir, "p");
  const r = await reader.tool(
    g.id,
    { tool: "search_content", query: "不应检索到" },
    "p",
  );
  expect(r.matches).toEqual([]);
  expect(r.index.failed).toBe(1);
  const files = await reader.tool(g.id, { tool: "browse_files" }, "p");
  expect(files.matches[0].error).toContain("不支持");
});
it("can pause and revoke an in-flight scan without resurrecting its index", async () => {
  const { reader, dir, profile } = await fixture();
  for (let i = 0; i < 60; i++)
    await fs.writeFile(path.join(dir, i + ".txt"), "索引测试" + i);
  const g = await reader.grant(dir, "p");
  await reader.manage(g.id, { action: "sync", scope: "p" });
  await reader.manage(g.id, { action: "pause", scope: "p" });
  expect(
    (await reader.manage(g.id, { action: "status", scope: "p" })).paused,
  ).toBe(true);
  await reader.manage(g.id, { action: "resume", scope: "p" });
  await reader.manage(g.id, { action: "revoke", scope: "p" });
  await expect(
    fs.stat(path.join(profile, "folder-index", g.id + ".json")),
  ).rejects.toThrow();
});
it("executes parsing and search through the isolated worker service", async () => {
  const { reader, dir } = await fixture(true);
  await fs.writeFile(path.join(dir, "规格.md"), "# 产品\n使用系统蓝色");
  const g = await reader.grant(dir, "p");
  const r = await reader.tool(
    g.id,
    { tool: "search_content", query: "系统蓝色" },
    "p",
  );
  expect(r.matches[0].path).toBe("规格.md");
  await reader.manage(g.id, { action: "revoke", scope: "p" });
});
