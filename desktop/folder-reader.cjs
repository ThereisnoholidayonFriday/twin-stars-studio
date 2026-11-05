const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseMaterial } = require("./local-materials.cjs");
// Capabilities are granted by the app's folder selection UI, never by model output.
function createFolderReader(profile) {
  const grantsFile = path.join(profile, "folder-access.json");
  let grants,
    saving = Promise.resolve();
  const cache = new Map();
  async function load() {
    if (grants) return grants;
    try {
      const data = JSON.parse(await fs.readFile(grantsFile, "utf8"));
      grants = Array.isArray(data)
        ? data.filter(
            (item) =>
              typeof item.id === "string" && typeof item.path === "string",
          )
        : [];
    } catch (error) {
      if (error.code !== "ENOENT")
        throw new Error("文件夹授权记录无法读取，请检查本机数据。");
      grants = [];
    }
    return grants;
  }
  async function grant(input) {
    if (typeof input !== "string" || !path.isAbsolute(input))
      throw new Error("请选择完整的本机文件夹路径。");
    const root = await fs.realpath(input);
    if (!(await fs.stat(root)).isDirectory())
      throw new Error("请指定文件夹，而不是单个文件。");
    await load();
    let selected = grants.find((item) => item.path === root);
    if (!selected) {
      selected = {
        id: crypto.randomUUID(),
        name: path.basename(root),
        path: root,
      };
      grants.push(selected);
      saving = saving
        .catch(() => {})
        .then(async () => {
          await fs.mkdir(profile, { recursive: true });
          await fs.writeFile(
            grantsFile + ".tmp",
            JSON.stringify(grants),
            "utf8",
          );
          await fs.rename(grantsFile + ".tmp", grantsFile);
        });
      await saving;
    }
    return selected;
  }
  async function resolve(id, relative = "") {
    const selected = (await load()).find((item) => item.id === id);
    if (!selected) throw new Error("此文件夹尚未关联，请重新选择文件夹。");
    if (
      typeof relative !== "string" ||
      relative.length > 4096 ||
      path.isAbsolute(relative) ||
      relative.split(/[\\/]/).includes("..") ||
      relative.includes("\0")
    )
      throw new Error("只允许读取关联文件夹内的相对路径。");
    const target = await fs.realpath(path.join(selected.path, relative));
    const rel = path.relative(selected.path, target);
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
      throw new Error("不能访问关联文件夹之外的文件。");
    return { target, selected };
  }
  async function parsed(id, relative) {
    const { target } = await resolve(id, relative);
    const stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error("该路径不是文件，请先列出目录。");
    if (stat.size > 50 * 1024 * 1024)
      throw new Error(
        "此文件超过单文件解析 50 MB 上限，请选择其导出的文本或图片版本。",
      );
    const key = target + "|" + stat.mtimeMs + "|" + stat.size;
    if (cache.has(key)) return cache.get(key);
    const result = await parseMaterial(
      await fs.readFile(target),
      path.basename(target),
    );
    // Keep at most two parsed files, not an entire project in memory.
    if (cache.size >= 2) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }
  async function tool(id, input) {
    if (!input || typeof input !== "object")
      throw new Error("文件工具参数无效。");
    const relative = input.path || "";
    const offset =
      Number.isInteger(input.offset) && input.offset >= 0 ? input.offset : 0;
    if (input.tool === "list_files") {
      const { target } = await resolve(id, relative);
      const entries = (
        await fs.readdir(target, { withFileTypes: true })
      ).filter(
        (entry) =>
          !entry.isSymbolicLink() &&
          !entry.name.startsWith(".") &&
          !entry.name.startsWith("~$"),
      );
      return {
        path: relative,
        entries: entries
          .slice(offset, offset + 100)
          .map((entry) => ({
            name: entry.name,
            path: path.join(relative, entry.name),
            type: entry.isDirectory() ? "directory" : "file",
          })),
        nextOffset: offset + 100 < entries.length ? offset + 100 : null,
        total: entries.length,
      };
    }
    if (input.tool === "search_files") {
      const { target } = await resolve(id);
      if (typeof input.query !== "string" || !input.query.trim())
        throw new Error("请输入文件名关键词。");
      const query = input.query.toLowerCase(),
        found = [];
      let scanned = 0,
        more = false;
      async function walk(dir) {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
          if (
            entry.isSymbolicLink() ||
            entry.name.startsWith(".") ||
            entry.name.startsWith("~$")
          )
            continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(full);
            if (more) return;
          } else {
            if (scanned++ < offset) continue;
            if (scanned > offset + 2000 || found.length >= 100) {
              more = true;
              return;
            }
            const rel = path.relative(target, full);
            if (rel.toLowerCase().includes(query)) found.push({ path: rel });
          }
        }
      }
      await walk(target);
      return {
        matches: found,
        nextOffset: more ? scanned - 1 : null,
        note: "按文件路径名称搜索，尚未读取文件正文。",
      };
    }
    if (input.tool === "read_file") {
      const data = await parsed(id, relative);
      return {
        path: relative,
        text: data.content.slice(offset, offset + 12000),
        totalCharacters: data.content.length,
        nextOffset:
          offset + 12000 < data.content.length ? offset + 12000 : null,
        images: data.images.map((image, index) => ({
          index,
          name: image.name,
          width: image.width,
          height: image.height,
        })),
        warnings: data.warnings,
        note: "图片仅列出索引；调用 open_image 才会将指定图片送给模型查看。",
      };
    }
    if (input.tool === "open_image") {
      const data = await parsed(id, relative),
        index = input.imageIndex ?? 0;
      if (!Number.isInteger(index) || index < 0 || index >= data.images.length)
        throw new Error("图片索引不存在，请先 read_file 查看图片清单。");
      const image = data.images[index];
      return {
        path: relative,
        imageIndex: index,
        name: image.name,
        width: image.width,
        height: image.height,
        image: image.source,
        warnings: data.warnings,
      };
    }
    throw new Error(
      "不支持的文件工具；只允许列目录、搜索文件名、读取文件和查看图片。",
    );
  }
  return { grant, tool, resolve };
}
module.exports = { createFolderReader };
