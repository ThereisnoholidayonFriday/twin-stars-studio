const { unzipSync } = require("fflate");
const path = require("node:path");
const { documentName } = require("./workflow-store.cjs");
const LIMIT = 64 * 1024 * 1024;

/** Import a document skill, preserving relative resources without running code. */
function skillPackage(input) {
  let files = input.uploads;
  if (input.archive) {
    const bytes = Buffer.from(input.archive.data || "", "base64");
    if (!bytes.length || bytes.length > LIMIT)
      throw new Error("Skill ZIP 为空或超过 64 MB");
    let total = 0,
      count = 0;
    const entries = unzipSync(bytes, {
      filter(entry) {
        if (entry.name.endsWith("/")) return false;
        if (++count > 500 || (total += entry.originalSize) > LIMIT)
          throw new Error("Skill 超过 500 个文件或解压后超过 64 MB");
        documentName(entry.name);
        return true;
      },
    });
    files = Object.entries(entries).map(([name, bytes]) => ({
      name,
      data: Buffer.from(bytes).toString("base64"),
    }));
  }
  if (!Array.isArray(files) || !files.length || files.length > 500)
    throw new Error("请选择包含 SKILL.md 的文件夹、ZIP 或单个 SKILL.md");
  let total = 0;
  const seen = new Set();
  files = files.map((file) => {
    const name = documentName(file.name),
      bytes = Buffer.from(file.data || "", "base64");
    if (seen.has(name.toLowerCase())) throw new Error("Skill 中有重复文件名");
    seen.add(name.toLowerCase());
    total += bytes.length;
    if (total > LIMIT) throw new Error("Skill 总大小超过 64 MB");
    return { name, data: bytes.toString("base64") };
  });
  const roots = files.filter((file) => /(^|\/)SKILL\.md$/i.test(file.name));
  if (roots.length !== 1)
    throw new Error("每次安装一个 Skill，资料中必须有且仅有一份 SKILL.md");
  const root = roots[0],
    prefix = root.name.slice(0, -8);
  if (files.some((file) => !file.name.startsWith(prefix)))
    throw new Error("配套文件必须位于 SKILL.md 所在文件夹内");
  const text = Buffer.from(root.data, "base64")
    .toString("utf8")
    .replace(/^\uFEFF/, "");
  if (!text.trim() || text.length > 1000000)
    throw new Error("SKILL.md 为空或正文过长");
  const frontmatter =
    text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || "";
  const field = (key) => {
    const match = frontmatter.match(
      new RegExp("^" + key + ":\\s*([^\\r\\n]*)", "m"),
    );
    if (!match) return "";
    if (/^[>|][-+]?$/.test(match[1].trim())) {
      const remainder = frontmatter.slice(match.index + match[0].length);
      return (remainder.match(/^(?:\r?\n[ \t]+[^\r\n]*)+/)?.[0] || "")
        .trim()
        .replace(/\s+/g, " ");
    }
    return match[1].trim().replace(/^(['"])(.*)\1$/, "$2");
  };
  const name =
    field("name") ||
    text.match(/^#\s+(.+)$/m)?.[1]?.trim() ||
    path.posix.basename(prefix.slice(0, -1)) ||
    "未命名 Skill";
  return {
    type: "skills",
    name,
    text,
    tags: "",
    category: "",
    metadata: { notes: field("description"), sourceTool: "skill-install" },
    uploads: files.map((file) => ({
      ...file,
      name: file.name.slice(prefix.length),
    })),
  };
}
module.exports = { skillPackage };
