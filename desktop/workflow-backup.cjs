const fs = require("node:fs/promises");
const path = require("node:path");
const { read, atomic } = require("./service-storage.cjs");
const {
  identifier,
  documentName,
  digest,
  uuid,
  stamp,
} = require("./workflow-store.cjs");

async function listBackups(profile) {
  const root = path.join(profile, "file-workspace-backups");
  const entries = await fs
    .readdir(root, { withFileTypes: true })
    .catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  const rows = [];
  for (const entry of entries.filter(
    (e) => e.isDirectory() && !e.isSymbolicLink(),
  )) {
    const manifest = await read(path.join(root, entry.name, "backup.json"));
    if (manifest?.schema === 1)
      rows.push({
        id: entry.name,
        createdAt: manifest.createdAt,
        label: manifest.label,
        projects: manifest.projects?.length || 0,
      });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function restoreBackup({ profile, store, backupId }) {
  identifier(backupId);
  const root = await fs.realpath(path.join(profile, "file-workspace-backups"));
  const source = await fs.realpath(path.join(root, backupId));
  if (!source.toLowerCase().startsWith((root + path.sep).toLowerCase()))
    throw Error("备份路径无效");
  const manifest = await read(path.join(source, "backup.json"));
  if (manifest?.schema !== 1 || !Array.isArray(manifest.projects))
    throw Error("备份不完整");
  const projects = [];
  for (const row of manifest.projects) {
    const p = await read(
      path.join(source, "projects", identifier(row.id), "project.json"),
    );
    if (
      p?.schema !== 1 ||
      !Array.isArray(p.files) ||
      !Array.isArray(p.run?.jobs)
    )
      throw Error("项目备份无效");
    projects.push(p);
  }
  const libraries = await read(path.join(source, "libraries.json"), []);
  if (!Array.isArray(libraries)) throw Error("资料库备份无效");
  // Check every required object before publishing any recovered project.
  const hashes = new Set();
  for (const file of [
    ...projects.flatMap((p) => p.files),
    ...libraries.flatMap((i) => i.files || []),
  ]) {
    documentName(file.name);
    identifier(file.id);
    if (!Array.isArray(file.versions) || !file.versions.length)
      throw Error("文件版本备份无效");
    for (const version of file.versions) {
      identifier(version.id);
      hashes.add(version.hash);
    }
    delete file.materialized;
  }
  for (const p of projects)
    for (const job of p.run.jobs)
      for (const input of job.snapshot?.transportInputs || [])
        hashes.add(input.hash);
  for (const hash of hashes) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("备份对象编号无效");
    const bytes = await fs.readFile(path.join(source, "objects", hash));
    if (digest(bytes) !== hash) throw Error("备份文件完整性校验失败");
    await store.object(bytes);
  }
  const libraryIds = new Map(libraries.map((i) => [i.id, uuid()]));
  for (const item of libraries) item.id = libraryIds.get(item.id);
  const result = {
    backupId,
    restoredAt: stamp(),
    projects: [],
    libraries: libraryIds.size,
    settings: "kept",
  };
  for (const old of projects) {
    const fresh = await store.create(old.name + " · 恢复");
    const p = {
      ...old,
      id: fresh.id,
      name: fresh.name,
      archived: false,
      restoredFrom: { backupId, projectId: old.id, at: stamp() },
    };
    p.bindings = (p.bindings || []).map((b) => ({
      ...b,
      id: libraryIds.get(b.id) || b.id,
    }));
    for (const file of p.files)
      if (file.binding)
        file.binding.id = libraryIds.get(file.binding.id) || file.binding.id;
    for (const job of p.run.jobs)
      if (job.status === "submitting") {
        job.status = "unknown";
        job.error = "备份中的请求尚未结束，请先查询原请求";
      }
    if (
      ["analyzing", "planning", "sampling", "producing", "revising"].includes(
        p.run.state,
      )
    )
      p.run.state = "paused";
    await store.save(p);
    result.projects.push({ id: p.id, name: p.name });
  }
  const libraryPath = path.join(store.root, "libraries.json");
  await atomic(libraryPath, [...(await read(libraryPath, [])), ...libraries]);
  // Preserve newer local receipts; copies retain provider task IDs for reconciliation.
  for (const folder of [
    "calls",
    "read-cache",
    "ocr-cache",
    "parse-cache",
    "capability-checks",
  ]) {
    const names = await fs.readdir(path.join(source, folder)).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const name of names.filter((n) => /^[a-zA-Z0-9_-]+\.json$/.test(n))) {
      const target = path.join(store.root, folder, name);
      if (!(await fs.stat(target).catch(() => null))) {
        const value = await read(path.join(source, folder, name));
        if (value) await atomic(target, value);
      }
    }
  }
  const settingsPath = path.join(store.root, "settings.json");
  if (!(await read(settingsPath))?.models?.length) {
    const previous = await read(path.join(source, "settings.json"));
    if (previous) {
      await atomic(settingsPath, previous);
      result.settings = "restored";
    }
  }
  await atomic(path.join(store.root, "restorations", uuid() + ".json"), result);
  return result;
}
module.exports = { listBackups, restoreBackup };
