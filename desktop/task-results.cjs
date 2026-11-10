const fs = require("node:fs/promises");
const path = require("node:path");
const { atomic, read, id, hash, within } = require("./service-storage.cjs");

// Receipts live in the desktop process: a worker/renderer exit cannot discard a paid result.
function createTaskResults(profile) {
  const root = (taskId) => path.join(profile, "agent-tasks", id(taskId));
  async function save(taskId, result) {
    const directory = root(taskId);
    await atomic(path.join(directory, "result.json"), result);
    if (!result?.images?.length) return result;
    const images = [],
      warnings = [];
    for (const source of result.images) {
      try {
        const { bytes, extension } =
          await require("./image-files.cjs").readImageSource(source);
        const sha256 = hash(bytes),
          name = `images/${sha256}.${extension}`;
        await fs.mkdir(path.dirname(path.join(directory, name)), {
          recursive: true,
        });
        await fs
          .writeFile(path.join(directory, name), bytes, { flag: "wx" })
          .catch((error) => {
            if (error.code !== "EEXIST") throw error;
          });
        images.push({
          path: name,
          sha256,
          mime: extension === "jpg" ? "image/jpeg" : `image/${extension}`,
        });
      } catch (error) {
        images.push(source);
        warnings.push("图片尚未持久保存：" + error.message);
      }
    }
    await atomic(path.join(directory, "result.json"), {
      ...result,
      images,
      ...(warnings.length ? { storageWarnings: warnings } : {}),
    });
    return load(taskId);
  }
  async function load(taskId) {
    const directory = root(taskId),
      result = await read(path.join(directory, "result.json"));
    if (!result?.images?.length) return result;
    return {
      ...result,
      images: await Promise.all(
        result.images.map(async (image) => {
          if (typeof image === "string") return image;
          const bytes = await fs.readFile(within(directory, image.path));
          if (hash(bytes) !== image.sha256) throw new Error("任务图片校验失败");
          return `data:${image.mime};base64,${bytes.toString("base64")}`;
        }),
      ),
    };
  }
  return { save, load };
}
module.exports = { createTaskResults };
