const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { atomic, atomicBytes, read } = require("./service-storage.cjs");

const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const digest = (value) =>
  crypto
    .createHash("sha256")
    .update(
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    )
    .digest("hex");
function identifier(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value))
    throw new Error("无效的记录编号");
  return value;
}
function documentName(value) {
  if (
    typeof value !== "string" ||
    value.length > 180 ||
    /[\\:\0<>|"?*]/.test(value) ||
    value.startsWith("/") ||
    value
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          /[. ]$/.test(p) ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
      )
  )
    throw new Error("文件名无效，请使用项目内的相对名称");
  return value;
}
function createWorkflowStore(profile) {
  const root = path.join(profile, "file-workspace");
  const projectRoot = (id) => path.join(root, "projects", identifier(id));
  const objectPath = (hash) => path.join(root, "objects", identifier(hash));
  async function object(bytes) {
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    const hash = digest(buffer),
      target = objectPath(hash);
    await fs.mkdir(path.dirname(target), { recursive: true });
    try {
      await fs.writeFile(target, buffer, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    return { hash, size: buffer.length };
  }
  async function bytes(file, version) {
    const v = version
      ? file.versions.find((v) => v.id === version)
      : file.versions.at(-1);
    if (!v) throw new Error("文件版本不存在");
    const result = await fs.readFile(objectPath(v.hash));
    if (digest(result) !== v.hash)
      throw new Error("文件完整性校验失败，请恢复备份");
    return result;
  }
  async function list() {
    const entries = await fs
      .readdir(path.join(root, "projects"), { withFileTypes: true })
      .catch((e) => {
        if (e.code === "ENOENT") return [];
        throw e;
      });
    const rows = [];
    for (const entry of entries.filter((e) => e.isDirectory())) {
      const p = await read(
        path.join(root, "projects", entry.name, "project.json"),
      );
      if (p)
        rows.push({
          id: p.id,
          name: p.name,
          kind: p.kind || (p.projectMode === "chat" ? "chat" : "production"),
          projectMode: p.projectMode || 'visual',
          updatedAt: p.updatedAt,
          state: p.run.state,
          slots: p.run.total || 0,
          archived: !!p.archived,
          deleted: !!p.deleted,
          pinnedAt: p.pinnedAt || "",
          activeSessionId: p.activeSessionId,
          sessions: (p.sessions || []).map((s) => ({
            id: s.id,
            name: s.name,
            kind: s.kind || "chat",
            archived: !!s.archived,
            deleted: !!s.deleted,
            pinnedAt: s.pinnedAt || "",
          })),
        });
    }
    return rows.sort(
      (a, b) =>
        b.pinnedAt.localeCompare(a.pinnedAt) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  }
  async function get(id) {
    const p = await read(path.join(projectRoot(id), "project.json"));
    if (!p || p.schema !== 1) throw new Error("项目不存在或格式不受支持");
    return p;
  }
  async function save(p) {
    p.updatedAt = stamp();
    p.revision = (p.revision || 0) + 1;
    await atomic(path.join(projectRoot(p.id), "project.json"), p);
    // Readable files are materialized views of the committed immutable versions.
    // The manifest is published last for versions and first for these repairable views.
    for (const file of p.files) {
      const folder =
        file.kind === "original"
          ? "原始资料"
          : file.kind === "output"
            ? "制作结果"
            : file.kind === "extracted"
              ? "可读资料"
              : "工作文档";
      const target = path.join(
        projectRoot(p.id),
        folder,
        documentName(file.name),
      );
      const current = file.versions.at(-1);
      if (!current) continue;
      const stat = await fs.stat(target).catch(() => null);
      if (!stat || file.materialized !== current.id) {
        await atomicBytes(target, await bytes(file));
        file.materialized = current.id;
      }
    }
    await atomic(path.join(projectRoot(p.id), "project.json"), p);
    return p;
  }
  async function create(name, kind = "production", fields = {}) {
    const id = uuid(),
      sessionId = uuid();
    const p = {
      schema: 1,
      id,
      kind: kind === "canvas" ? "canvas" : kind === "chat" ? "chat" : "production",
      projectMode: kind === 'chat' || kind === 'canvas' ? 'chat' : 'visual',
      name: String(name || "未命名项目")
        .trim()
        .slice(0, 100),
      createdAt: stamp(),
      revision: 0,
      files: [],
      sources: [],
      sessions: [{ id: sessionId, name: kind === "canvas" ? "灵感画布 1" : kind === "chat" ? "普通对话" : "制作任务", kind: kind === "canvas" ? "canvas" : "chat", messages: [] }],
      activeSessionId: sessionId,
      bindings: [],
      run: {
        id: uuid(),
        createdAt: stamp(),
        state: "intake",
        goal: "",
        mode: "set",
        total: 0,
        approvals: [],
        jobs: [],
        decisions: [],
        events: [],
        gaps: [],
        sampleSlotId: "",
        modelIds: {},
      },
    };
    if (fields.canvasModelIds) p.run.modelIds = fields.canvasModelIds;
    return save({ ...p, ...fields });
  }
  async function put(
    p,
    {
      name,
      content,
      kind = "working",
      role = "custom",
      mime = "text/markdown",
      sourceIds,
      fileId,
      expectedVersion,
      reason = "",
      force = false,
    },
  ) {
    name = documentName(name);
    let file = fileId
      ? p.files.find((f) => f.id === fileId)
      : p.files.find((f) => f.name === name && f.kind === kind);
    if (fileId && !file) throw new Error("文件不存在");
    if (file && file.kind !== "working" && !force)
      throw new Error("原件及执行记录不可覆盖");
    if (
      file &&
      expectedVersion !== undefined &&
      file.versions.at(-1).id !== expectedVersion
    )
      throw new Error("文件已更新，请重新载入后再保存");
    const blob = await object(content);
    if (file?.versions.at(-1).hash === blob.hash) return file;
    const version = { id: uuid(), ...blob, createdAt: stamp(), reason };
    if (!file) {
      file = {
        id: uuid(),
        name,
        kind,
        role,
        mime,
        sourceIds: sourceIds || [],
        versions: [],
      };
      p.files.push(file);
    }
    file.versions.push(version);
    if (sourceIds) file.sourceIds = sourceIds;
    return file;
  }
  const content = async (p, name) => {
    const file = p.files.find((f) => f.kind === "working" && f.name === name);
    return file ? (await bytes(file)).toString("utf8") : "";
  };
  async function backup(label = "manual") {
    await fs.mkdir(root, { recursive: true });
    const destination = path.join(
      profile,
      "file-workspace-backups",
      `${stamp().replace(/[:.]/g, "-")}-${identifier(label)}`,
    );
    await fs.cp(root, destination, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    await atomic(path.join(destination, "backup.json"), {
      schema: 1,
      createdAt: stamp(),
      label,
      projects: await list(),
    });
    return destination;
  }
  return {
    root,
    projectRoot,
    objectPath,
    create,
    list,
    get,
    save,
    put,
    object,
    bytes,
    content,
    backup,
  };
}
module.exports = {
  createWorkflowStore,
  identifier,
  documentName,
  digest,
  uuid,
  stamp,
};
