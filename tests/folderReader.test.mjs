import { it, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { createFolderReader } from "../desktop/folder-reader.cjs";
const roots = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "studio-folder-"));
  roots.push(root);
  const directory = path.join(root, "source");
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, "需求.txt"), "产品色号：蓝色。");
  return { root, directory, profile: path.join(root, "profile") };
}
it("links without parsing files and reads only requested files, persisting the grant across restart", async () => {
  const { directory, profile } = await fixture();
  await fs.writeFile(path.join(directory, "坏图.png"), "not an image");
  const reader = createFolderReader(profile),
    folder = await reader.grant(directory);
  const listing = await reader.tool(folder.id, { tool: "list_files" });
  expect(listing.entries).toHaveLength(2);
  expect(JSON.stringify(listing)).not.toContain("蓝色");
  const resumed = createFolderReader(profile);
  expect(
    (await resumed.tool(folder.id, { tool: "read_file", path: "需求.txt" }))
      .text,
  ).toContain("蓝色");
  expect(
    (await resumed.tool(folder.id, { tool: "search_files", query: "需求" }))
      .matches,
  ).toHaveLength(1);
  await fs.writeFile(path.join(directory, "需求.txt"), "产品色号：新的红色。");
  expect(
    (await resumed.tool(folder.id, { tool: "read_file", path: "需求.txt" }))
      .text,
  ).toContain("新的红色");
});
it("blocks ungranted folders, traversal, symlink escape and unsupported actions", async () => {
  const { root, directory, profile } = await fixture();
  const reader = createFolderReader(profile),
    folder = await reader.grant(directory);
  await fs.mkdir(path.join(root, "outside"));
  await fs.writeFile(path.join(root, "outside", "secret.txt"), "private");
  await fs.symlink(
    path.join(root, "outside"),
    path.join(directory, "escape"),
    "junction",
  );
  await expect(reader.tool("fake", { tool: "list_files" })).rejects.toThrow(
    "尚未关联",
  );
  await expect(
    reader.tool(folder.id, {
      tool: "read_file",
      path: "../outside/secret.txt",
    }),
  ).rejects.toThrow("相对路径");
  await expect(
    reader.tool(folder.id, { tool: "read_file", path: "escape/secret.txt" }),
  ).rejects.toThrow("之外");
  await expect(
    reader.tool(folder.id, { tool: "exec", command: "anything" }),
  ).rejects.toThrow("不支持");
  expect(
    (await reader.tool(folder.id, { tool: "list_files" })).entries.some(
      (entry) => entry.name === "escape",
    ),
  ).toBe(false);
});
it("does not transmit image bytes until an image is explicitly opened and pages long text", async () => {
  const { directory, profile } = await fixture();
  await sharp({
    create: { width: 20, height: 10, channels: 3, background: "#f00" },
  })
    .png()
    .toFile(path.join(directory, "图.png"));
  await fs.writeFile(path.join(directory, "长文.txt"), "a".repeat(13000));
  const reader = createFolderReader(profile),
    folder = await reader.grant(directory);
  const metadata = await reader.tool(folder.id, {
    tool: "read_file",
    path: "图.png",
  });
  expect(metadata.images[0]).toMatchObject({ index: 0, width: 20 });
  expect(JSON.stringify(metadata)).not.toContain("base64");
  const opened = await reader.tool(folder.id, {
    tool: "open_image",
    path: "图.png",
    imageIndex: 0,
  });
  expect(opened.image).toMatch(/^data:image\/jpeg;base64,/);
  const first = await reader.tool(folder.id, {
    tool: "read_file",
    path: "长文.txt",
  });
  expect(first.nextOffset).toBe(12000);
  expect(
    (
      await reader.tool(folder.id, {
        tool: "read_file",
        path: "长文.txt",
        offset: 12000,
      })
    ).text,
  ).toHaveLength(1000);
});
