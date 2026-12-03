const fs = require("node:fs/promises");
const path = require("node:path");
const { credentialEndpoint } = require("./model-credential-endpoint.cjs");
const sharp = require("sharp");
const { zip, strToU8, unzipSync } = require("fflate");
const { atomic, atomicBytes, read } = require("./service-storage.cjs");
const {
  createWorkflowStore,
  uuid,
  stamp,
  digest,
  identifier,
  documentName,
} = require("./workflow-store.cjs");
const {
  validatePlan,
  planSignature,
  slotSignature,
  approvedCandidate,
} = require("./workflow-plan.cjs");
const { createWorkflowRunner } = require("./workflow-runner.cjs");
const ROLES = ["product", "requirements", "reference", "training", "custom"];
const ACTIVE = ["analyzing", "planning", "sampling", "producing", "revising"];
const safeName = (value) =>
  String(value || "文件")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 120) || "文件";
const mimeOf = (name) =>
  /\.png$/i.test(name)
    ? "image/png"
    : /\.jpe?g$/i.test(name)
      ? "image/jpeg"
      : /\.webp$/i.test(name)
        ? "image/webp"
        : /\.(gif|svg|tiff?|avif)$/i.test(name)
          ? {
              gif: "image/gif",
              svg: "image/svg+xml",
              tif: "image/tiff",
              tiff: "image/tiff",
              avif: "image/avif",
            }[path.extname(name).slice(1).toLowerCase()]
          : /\.pdf$/i.test(name)
            ? "application/pdf"
            : /\.json$/i.test(name)
              ? "application/json"
              : /\.(md|txt|csv)$/i.test(name)
                ? "text/plain"
                : "application/octet-stream";
function createWorkflowService({
  profile,
  credentials,
  models: injectedModels,
  probeForward,
  notify = () => {},
  parse,
  dialog,
  window,
  shell,
  downloadsPath,
}) {
  const store = createWorkflowStore(profile),
    mutations = new Map();
  const personalProfile =
    require("./workflow-profile.cjs").createProfileService(profile);
  const settingsPath = path.join(store.root, "settings.json"),
    libraryPath = path.join(store.root, "libraries.json");
  const settings = async () => {
    const config = await read(settingsPath, {
      models: [],
      defaults: { analysis: "", vision: "", image: "" },
    });
    const { detectModelCapabilities, isOcrModel } =
      await import("../server/modelCapabilities.mjs");
    const { modelDefaults } = await import("../server/modelRoles.mjs");
    return {
      ...config,
      defaults: modelDefaults(config.defaults),
      models: config.models.map((m) => ({
        ...m,
        modelId: isOcrModel(m.modelId) ? "glm-ocr" : m.modelId,
        capabilities: detectModelCapabilities(m).capabilities,
      })),
    };
  };
  const models =
    injectedModels ||
    require("./workflow-models.cjs").createWorkflowModels({
      profile,
      credentials,
    });
  const runner = createWorkflowRunner({ store, models, settings, notify });
  const canvas = require('./inspiration-service.cjs').createInspirationService({ store, models, settings, exclusive, notify, hostCall: call, dialog, window, downloadsPath });
  const { libraryText } = require("./workflow-library.cjs");
  const library = require("./workflow-library.cjs").createLibraryService({
    store,
    libraryPath,
    mimeOf,
    material,
    models,
    settings,
  });
  let restoring;
  let separating;
  function ensureSeparateCanvases() {
    return separating ||= (async () => {
      for (const row of await store.list()) {
        if (row.kind === "canvas") continue;
        const source = await store.get(row.id);
        const embedded = source.sessions.filter(s => s.kind === "canvas");
        if (!embedded.length) continue;
        // Preserve the original manifest and immutable objects before moving ownership.
        const snapshot = path.join(store.projectRoot(source.id), "migrations", "before-canvas-separation.json");
        if (!await read(snapshot)) await atomic(snapshot, source);
        for (const session of embedded) {
          const id = "canvas-" + digest(source.id + ":" + session.id).slice(0, 32);
          const existing = await read(path.join(store.projectRoot(id), "project.json"));
          if (existing && (existing.migratedFrom?.projectId !== source.id || existing.migratedFrom?.sessionId !== session.id))
            throw new Error("画布迁移编号冲突，原资料已保留");
          if (!existing) {
            const prefix = "灵感画布/" + session.id + "/";
            await store.create(source.name + " · " + session.name, "canvas", {
              id,
              files: structuredClone(source.files.filter(f => f.canvas && f.name.startsWith(prefix))).map(f => { delete f.materialized; return f; }),
              sessions: [structuredClone(session)],
              activeSessionId: session.id,
              migratedFrom: { projectId: source.id, sessionId: session.id },
              archived: !!source.archived,
              deleted: !!source.deleted,
              pinnedAt: source.pinnedAt || "",
              canvasModelIds: structuredClone(source.run.modelIds || {}),
            });
          }
          source.canvasMigrations ||= {};
          source.canvasMigrations[session.id] = id;
        }
        const ids = new Set(embedded.map(s => s.id));
        source.sessions = source.sessions.filter(s => !ids.has(s.id));
        source.files = source.files.filter(f => !f.canvas || !embedded.some(s => f.name.startsWith("灵感画布/" + s.id + "/")));
        if (!source.sessions.length) source.sessions.push({ id: uuid(), name: "制作任务", kind: "chat", messages: [] });
        if (!source.sessions.some(s => s.id === source.activeSessionId)) source.activeSessionId = source.sessions[0].id;
        source.kind = "production";
        await store.save(source);
      }
    })().catch(error => { separating = undefined; throw error; });
  }
  async function exclusive(id, fn) {
    identifier(id);
    if (mutations.has(id) || runner.isRunning(id))
      throw new Error("项目正在执行或保存，请先等待或暂停");
    let finish;
    const token = {
      done: new Promise((resolve) => {
        finish = resolve;
      }),
    };
    mutations.set(id, token);
    try {
      return await fn(await store.get(id));
    } finally {
      if (mutations.get(id) === token) mutations.delete(id);
      finish();
      notify({ projectId: id });
    }
  }
  async function material(bytes, name) {
    if (parse) return parse(bytes, name);
    // Parsing is isolated from Electron's UI/IPC host; uploads never call a model.
    const { Worker } = require("node:worker_threads");
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, "workflow-parser.cjs"), {
        workerData: { bytes, name },
      });
      let settled = false;
      worker.once("message", (result) => {
        settled = true;
        result.error ? reject(new Error(result.error)) : resolve(result.data);
      });
      worker.once("error", reject);
      worker.once("exit", (code) => {
        if (!settled) reject(new Error(`资料读取进程退出 (${code})`));
      });
    });
  }
  async function importBytes(
    p,
    { name, data, role = "custom", retry = false, bindingId },
  ) {
    if (!ROLES.includes(role)) throw new Error("请选择有效的资料类别");
    if (!Buffer.isBuffer(data)) throw new Error("文件内容无效");
    if (!data.length || data.length > 128 * 1024 * 1024)
      throw new Error("文件为空或超过 128 MB，请拆分后上传");
    const hash = digest(data),
      existing = p.files.find(
        (f) =>
          f.kind === "original" &&
          !f.superseded &&
          (!bindingId || f.binding?.id === bindingId) &&
          f.role === role &&
          f.versions.at(-1).hash === hash,
      );
    if (existing && !retry) return existing;
    const namePart = safeName(name),
      original =
        existing ||
        (await store.put(p, {
          name: `${uuid().slice(0, 8)}/${namePart}`,
          content: data,
          kind: "original",
          role,
          mime: mimeOf(namePart),
        }));
    original.label = namePart;
    const source = p.sources.find((s) => s.fileId === original.id) || {
      fileId: original.id,
    };
    if (!p.sources.includes(source)) p.sources.push(source);
    source.status = "reading";
    source.imageIds = [];
    delete source.error;
    await runner.persist(p, `保存原件：${namePart}`);
    try {
      const cachePath = path.join(
        store.root,
        "parse-cache",
        hash + "-local-1.json",
      );
      let parsed = await read(cachePath);
      if (!parsed) {
        parsed = await material(data, namePart);
        await atomic(cachePath, parsed);
      }
      const extracted = await store.put(p, {
        name: `${original.id}/正文.json`,
        content: JSON.stringify(
          {
            content: parsed.content || "",
            locations: parsed.locations || [],
            warnings: parsed.warnings || [],
          },
          null,
          2,
        ),
        kind: "extracted",
        role,
        mime: "application/json",
        sourceIds: [original.id],
        force: retry,
      });
      source.extractedId = extracted.id;
      source.warnings = parsed.warnings || [];
      if (/^image\//.test(original.mime)) {
        const meta = await sharp(data, {
          limitInputPixels: 80000000,
        }).metadata();
        original.width = meta.width;
        original.height = meta.height;
        source.imageIds.push(original.id);
      } else
        for (const [index, img] of (parsed.images || []).entries()) {
          const raw = img.bytes
            ? Buffer.from(img.bytes)
            : img.source?.startsWith("data:")
              ? Buffer.from(
                  img.source.slice(img.source.indexOf(",") + 1),
                  "base64",
                )
              : null;
          if (!raw) continue;
          const png = await sharp(raw, { limitInputPixels: 80000000 })
            .png()
            .toBuffer();
          const file = await store.put(p, {
            name: `${original.id}/图片-${index + 1}.png`,
            content: png,
            kind: "extracted",
            role,
            mime: "image/png",
            sourceIds: [original.id],
            force: retry,
          });
          file.label = img.name || `${namePart} · 图片 ${index + 1}`;
          file.width = img.width;
          file.height = img.height;
          source.imageIds.push(file.id);
        }
      source.status = "ready";
    } catch (error) {
      source.status = "failed";
      source.error = error.message;
    }
    await runner.persist(
      p,
      source.status === "ready"
        ? `资料已保存：${namePart}`
        : `原件已保留，解析失败：${namePart}`,
    );
    return original;
  }
  async function hydrate(p) {
    const plan = await runner.getPlan(p);
    return {
      ...p,
      files: p.files.filter(f => !f.canvas),
      busy: runner.isRunning(p.id) || mutations.has(p.id),
      plan,
      planIssues: plan ? validatePlan(plan, p) : [],
      planSignature: plan ? planSignature(p, plan) : "",
      adopted: plan
        ? Object.fromEntries(
            plan.slots.map((s) => [s.id, approvedCandidate(p, s)?.id || ""]),
          )
        : {},
      signatures: plan
        ? Object.fromEntries(plan.slots.map((s) => [s.id, slotSignature(p, s)]))
        : {},
    };
  }
  async function freezeModels(p, input = {}) {
    const config = await settings();
    // Legacy callers/snapshots keep their original role contract. The new UI
    // writes exactly three roles; old confirmed tasks are never migrated here.
    p.run.modelIds = { ...config.defaults, ...p.run.modelIds, ...input };
    const mergedRoles =
      Object.hasOwn(config.defaults, "reading") ||
      Object.hasOwn(input, "reading");
    if (mergedRoles) {
      const { modelDefaults } = await import("../server/modelRoles.mjs");
      p.run.modelIds = modelDefaults({ ...config.defaults, ...input });
      p.run.modelRolesVersion = 2;
    } else delete p.run.modelRolesVersion;
    p.run.modelConfigs = {};
    p.run.slotImageModels = {};
    for (const role of mergedRoles
      ? ["analysis", "image", "reading"]
      : ["analysis", "vision", "image", "ocr"])
      p.run.modelConfigs[role] =
        config.models.find((m) => m.id === p.run.modelIds[role]) || null;
  }
  async function fileEdit(p, input) {
    const file = p.files.find((f) => f.id === input.fileId);
    if (file?.kind !== "working")
      throw new Error("只能修改工作文档，原件保持不变");
    if (file.versions.at(-1).id !== input.expectedVersion)
      throw new Error("文件已更新，请载入最新版本后再保存");
    if (typeof input.content !== "string" || input.content.length > 1000000)
      throw new Error("文档内容无效或过大");
    const plan = await runner.getPlan(p),
      before = plan
        ? Object.fromEntries(plan.slots.map((s) => [s.id, slotSignature(p, s)]))
        : {};
    if (file.name === "图需.json") {
      const next = JSON.parse(input.content);
      validatePlan(next, p);
      await runner.writePlan(p, next, "用户编辑图需");
    } else if (file.name.startsWith("提示词/") && plan) {
      const id = file.name.slice("提示词/".length, -3),
        slot = plan.slots.find((s) => s.id === id);
      if (!slot) throw new Error("对应图位已移除");
      slot.prompt = input.content;
      await runner.writePlan(p, plan, "用户编辑提示词");
    } else if (file.name === "视觉方案.md")
      throw new Error("视觉方案由图需生成，请编辑图需表格或在对话中修改方案");
    else
      await store.put(p, {
        fileId: file.id,
        name: file.name,
        content: input.content,
        expectedVersion: input.expectedVersion,
        reason: input.reason || "用户编辑",
      });
    const next = await runner.getPlan(p);
    p.run.affected = next
      ? next.slots
          .filter((s) => before[s.id] !== slotSignature(p, s))
          .map((s) => s.id)
      : [];
    p.run.state =
      p.run.mode === "documents"
        ? "documents_ready"
        : next
          ? "awaiting_plan"
          : "intake";
    runner.message(
      p,
      `已保存 ${file.label || file.name} 新版本。${p.run.affected.length ? "受影响图位：" + p.run.affected.join("、") : "已有图片保持原版本。"}`,
      "change",
    );
    await runner.persist(p, "文件已保存");
    return hydrate(p);
  }
  async function archive(entries) {
    return new Promise((resolve, reject) =>
      zip(entries, { level: 0 }, (error, value) =>
        error ? reject(error) : resolve(Buffer.from(value)),
      ),
    );
  }
  async function exportProject(p, delivery, includeDocuments) {
    const entries = {},
      plan = await runner.getPlan(p),
      items = [];
    let total = 0;
    const add = async (name, file, version) => {
      const bytes = await store.bytes(file, version);
      total += bytes.length;
      if (total > 512 * 1024 * 1024)
        throw new Error("导出超过 512 MB，请缩小范围");
      entries[name] = bytes;
    };
    if (delivery) {
      if (!plan) throw new Error("当前项目没有图需");
      for (const slot of plan.slots) {
        const job = approvedCandidate(p, slot);
        if (job) {
          const file = p.files.find((f) => f.id === job.fileId),
            name = `成图/${safeName(slot.language)}/${safeName(slot.color)}/${safeName(slot.title)}-${slot.id}.png`;
          await add(name, file);
          items.push({
            slotId: slot.id,
            title: slot.title,
            status: "delivered",
            jobId: job.id,
            path: name,
          });
        } else
          items.push({
            slotId: slot.id,
            title: slot.title,
            status: "missing",
            reason: "没有符合当前图需的已采用版本",
          });
      }
      if (!items.some((i) => i.status === "delivered"))
        throw new Error("请先采用至少一张符合当前图需的成图");
      entries["交付清单.json"] = strToU8(
        JSON.stringify(
          {
            required: items.length,
            delivered: items.filter((i) => i.status === "delivered").length,
            items,
          },
          null,
          2,
        ),
      );
      entries["交付说明.txt"] = strToU8(
        `应交 ${items.length} 张，实交 ${items.filter((i) => i.status === "delivered").length} 张。\n${items
          .filter((i) => i.status === "missing")
          .map((i) => `${i.title}：${i.reason}`)
          .join("\n")}\n本包不含 PSD/PSB。`,
      );
      if (includeDocuments)
        for (const file of p.files.filter((f) => f.kind === "working"))
          await add("制作文档/" + file.name, file);
    } else {
      entries["project.json"] = strToU8(JSON.stringify(p, null, 2));
      const hashes = new Set();
      for (const file of p.files)
        for (const version of file.versions)
          if (!hashes.has(version.hash)) {
            hashes.add(version.hash);
            await add("objects/" + version.hash, file, version.id);
          }
      for (const job of p.run.jobs)
        for (const input of job.snapshot.transportInputs || []) {
          if (hashes.has(input.hash)) continue;
          const bytes = await fs.readFile(store.objectPath(input.hash));
          total += bytes.length;
          if (total > 512 * 1024 * 1024)
            throw new Error("导出超过 512 MB，请缩小范围");
          entries["objects/" + input.hash] = bytes;
          hashes.add(input.hash);
        }
    }
    const output = await archive(entries);
    if (dialog) {
      const chosen = await dialog.showSaveDialog(window, {
        title: delivery ? "导出交付包" : "导出项目资料包",
        defaultPath:
          safeName(p.name) + (delivery ? "-交付.zip" : ".twinstars.zip"),
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (chosen.canceled) return { cancelled: true };
      await atomicBytes(chosen.filePath, output);
      if (delivery) {
        p.run.state = items.some((i) => i.status === "missing")
          ? "partial"
          : "completed";
        p.run.deliveries ||= [];
        p.run.deliveries.push({ at: stamp(), items });
        await runner.persist(p, "交付包已导出");
      }
      return { path: chosen.filePath, items };
    }
    if (delivery) {
      p.run.state = items.some((i) => i.status === "missing")
        ? "partial"
        : "completed";
      p.run.deliveries ||= [];
      p.run.deliveries.push({ at: stamp(), items });
      await runner.persist(p, "交付包已导出");
    }
    return {
      data: output.toString("base64"),
      name: safeName(p.name) + (delivery ? "-交付.zip" : ".twinstars.zip"),
      items,
    };
  }
  async function call(action, input = {}) {
    if (!input || typeof input !== "object") throw new Error("请求参数无效");
    await ensureSeparateCanvases();
    if (action === "profile.get") return personalProfile.get();
    if (action === "profile.save") return personalProfile.save(input);
    if (action === "canvas.invoke") {
      if (restoring) throw new Error('正在恢复备份，请稍后操作画布');
      return canvas.invoke(input);
    }
    if (input.projectId) await canvas.idle(input.projectId);
    if (
      restoring &&
      ![
        "workspace.list",
        "project.get",
        "file.read",
        "calls.list",
        "workspace.backups",
      ].includes(action)
    )
      throw new Error("正在恢复备份，请稍后再操作");
    if (action === "workspace.backups")
      return require("./workflow-backup.cjs").listBackups(profile);
    if (action === "workspace.restore") {
      if (runnerCount()) throw new Error("请暂停运行中的任务再恢复备份");
      restoring = require("./workflow-backup.cjs").restoreBackup({
        profile,
        store,
        backupId: input.backupId,
      });
      try {
        const result = await restoring;
        separating = undefined;
        await ensureSeparateCanvases();
        notify({ label: "备份已恢复为独立项目，当前资料保留" });
        return result;
      } finally {
        restoring = undefined;
      }
    }
    if (action === "workspace.list")
      return {
        projects: await store.list(),
        settings: await settings(),
        libraries: await read(libraryPath, []),
      };
    if (action === "calls.list") {
      const files = await fs
        .readdir(path.join(store.root, "calls"))
        .catch(() => []);
      const rows = [];
      for (const name of files.filter((n) => n.endsWith(".json"))) {
        const r = await read(path.join(store.root, "calls", name));
        if (r)
          rows.push({
            id: r.id,
            projectId: r.projectId,
            modelId: r.modelId,
            action: r.action,
            status: r.status,
            startedAt: r.startedAt,
            finishedAt: r.finishedAt,
            providerTaskId: r.providerTaskId,
            error: r.error,
          });
      }
      return rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    }
    if (action === "workspace.legacy") {
      const report = await require("./workflow-migration.cjs").migrate({
        state: input.state,
        ids: input.projectIds,
        profile,
        store,
        importBytes,
        runner,
        libraryPath,
      });
      const legacy = input.state?.state || input.state;
      if (!(await settings()).models.length && legacy.models?.length) {
        try {
          const valid = legacy.models.filter(
            (m) => m.status !== "demo" && m.baseUrl && m.modelId,
          );
          const first = (cap) =>
            valid.find(
              (m) =>
                m.capabilities?.includes(cap) &&
                m.capabilities?.includes("text"),
            ) || valid.find((m) => m.capabilities?.includes(cap));
          await call("settings.save", {
            models: valid,
            defaults: {
              analysis: first("text")?.id || "",
              vision: first("vision")?.id || "",
              image: first("image")?.id || "",
            },
          });
          report.modelsImported = valid.length;
        } catch (error) {
          report.modelWarning = error.message;
        }
      }
      await atomic(path.join(report.backup, "migration-report.json"), report);
      return report;
    }
    if (action === "project.create") {
      if (input.kind && !["canvas", "production"].includes(input.kind)) throw new Error("请选择灵感画布或视觉制作");
      return hydrate(await store.create(input.name, input.kind || input.projectMode));
    }
    if (
      action === "project.get" ||
      (action === "session.select" && runner.isRunning(input.projectId))
    ) {
      const p = await store.get(input.projectId);
      const view = await hydrate(p);
      if (input.sessionId) {
        if (
          !p.sessions.some(
            (s) => s.id === input.sessionId && !s.archived && !s.deleted,
          )
        )
          throw new Error("对话不存在或已归档");
        view.activeSessionId = input.sessionId;
      }
      return view;
    }
    if (action === "workspace.import") {
      const raw = Buffer.from(input.data || "", "base64");
      if (raw.length > 512 * 1024 * 1024) throw new Error("项目包超过 512 MB");
      let size = 0;
      const archive = unzipSync(raw, {
        filter: (e) => {
          size += e.originalSize;
          if (size > 512 * 1024 * 1024) throw new Error("解压内容超过 512 MB");
          return (
            e.name === "project.json" || /^objects\/[a-f0-9]{64}$/.test(e.name)
          );
        },
      });
      const old = JSON.parse(
        Buffer.from(archive["project.json"] || []).toString(),
      );
      if (old.schema !== 1 || !Array.isArray(old.files))
        throw new Error("项目包格式无效");
      for (const file of old.files) {
        documentName(file.name);
        identifier(file.id);
        if (!["original", "extracted", "working", "output"].includes(file.kind))
          throw new Error("文件类别无效");
        for (const v of file.versions) {
          identifier(v.id);
          const bytes = archive["objects/" + v.hash];
          if (!bytes || digest(Buffer.from(bytes)) !== v.hash)
            throw new Error("项目包缺少文件或校验失败");
          await store.object(Buffer.from(bytes));
        }
        delete file.materialized;
      }
      for (const [name, bytes] of Object.entries(archive)) {
        if (!name.startsWith("objects/")) continue;
        if (digest(Buffer.from(bytes)) !== name.slice(8))
          throw new Error("项目包对象校验失败");
        await store.object(Buffer.from(bytes));
      }
      const next = await store.create(input.name || old.name + " · 导入", old.kind || old.projectMode);
      if (old.projectMode === 'chat') next.chatPreferences = old.chatPreferences;
      next.files = old.files;
      next.sources = old.sources || [];
      next.bindings = old.bindings || [];
      next.sessions = old.sessions?.length ? old.sessions : next.sessions;
      next.activeSessionId =
        next.sessions.find((s) => !s.archived && !s.deleted)?.id || "";
      next.history = { importedAt: stamp(), run: old.run };
      next.run.modelIds = old.run?.modelIds || {};
      await runner.persist(next, "资料包已导入，旧执行记录作为历史保留");
      separating = undefined;
      await ensureSeparateCanvases();
      return hydrate(await store.get(next.id));
    }
    if (action === "task.pause") {
      await runner.pause(input.projectId);
      return hydrate(await store.get(input.projectId));
    }
    if (action === "settings.save" || action === "settings.groups") {
      if (
        action === "settings.save" &&
        (!Array.isArray(input.models) || input.models.length > 100)
      )
        throw new Error("模型配置无效");
      const previous = await settings();
      const sourceGroups = input.modelGroups ?? previous.modelGroups ?? [];
      if (!Array.isArray(sourceGroups) || sourceGroups.length > 100)
        throw new Error("模型分组无效");
      const modelGroups = [];
      for (const group of sourceGroups) {
        identifier(group.id);
        const name = String(group.name || "").trim();
        if (!name || name.length > 60)
          throw new Error("分组名称需为 1–60 个字符");
        if (
          modelGroups.some(
            (g) =>
              g.id === group.id || g.name.toLowerCase() === name.toLowerCase(),
          )
        )
          throw new Error("分组名称或编号重复");
        modelGroups.push({ id: group.id, name });
      }
      if (action === "settings.groups") {
        const assignments = input.assignments || [];
        if (!Array.isArray(assignments) || assignments.length > 100)
          throw new Error("模型分组归属无效");
        for (const item of assignments) {
          if (
            !previous.models.some((m) => m.id === item.id) ||
            (item.groupId && !modelGroups.some((g) => g.id === item.groupId))
          )
            throw new Error("模型或分组不存在");
        }
        const grouped = previous.models.map((m) => {
          const groupId =
            assignments.find((a) => a.id === m.id)?.groupId ?? m.groupId ?? "";
          return {
            ...m,
            groupId: modelGroups.some((g) => g.id === groupId) ? groupId : "",
          };
        });
        await atomic(settingsPath, {
          ...previous,
          models: grouped,
          modelGroups,
        });
        return settings();
      }
      const cleaned = [];
      const { detectModelCapabilities, boundCapabilityMetadata } =
        await import("../server/modelCapabilities.mjs");
      for (const m of input.models) {
        identifier(m.id);
        if (cleaned.some((v) => v.id === m.id)) throw new Error("模型编号重复");
        if (
          m.protocol &&
          !["openai", "responses", "anthropic", "gemini"].includes(m.protocol)
        )
          throw new Error("模型协议无效");
        const { modelBaseUrl } = await import("../server/modelBridge.mjs");
        const baseUrl = modelBaseUrl(m.baseUrl, m.protocol);
        if (!String(m.modelId || "").trim()) throw new Error("请输入模型 ID");
        const oldModel = previous.models.find((v) => v.id === m.id);
        const changedModel =
          oldModel &&
          (oldModel.modelId !== String(m.modelId).trim() ||
            oldModel.baseUrl !== baseUrl);
        cleaned.push({
          id: m.id,
          groupId: modelGroups.some(
            (g) =>
              g.id ===
              (m.groupId ??
                previous.models.find((v) => v.id === m.id)?.groupId),
          )
            ? (m.groupId ?? previous.models.find((v) => v.id === m.id)?.groupId)
            : "",
          name: String(m.name || m.modelId).slice(0, 100),
          provider: String(m.provider || "自定义"),
          modelId:
            String(m.modelId).trim().toLowerCase() === "glm-ocr"
              ? "glm-ocr"
              : String(m.modelId).trim(),
          baseUrl,
          protocol: m.protocol || "openai",
          capabilities: detectModelCapabilities({
            ...m,
            ...(changedModel ? { capabilities: [] } : {}),
          }).capabilities,
          ...(boundCapabilityMetadata({ ...m, baseUrl })
            ? { capabilityMetadata: boundCapabilityMetadata({ ...m, baseUrl }) }
            : {}),
          concurrency: Math.max(1, Math.min(8, Number(m.concurrency) || 1)),
          status: "unverified",
          ...Object.fromEntries(
            [
              "chatPath",
              "modelsPath",
              "imagePath",
              "imageEditPath",
              "imageAdapter",
              "maxOutputTokens",
              "connectionMode",
            ]
              .filter((k) => m[k] !== undefined)
              .map((k) => [k, m[k]]),
          ),
        });
      }
      const defaults = Object.fromEntries(
        (Object.hasOwn(input.defaults || {}, "reading")
          ? ["analysis", "image", "reading"]
          : ["analysis", "vision", "image"]
        ).map((k) => [k, input.defaults?.[k] || ""]),
      );
      if (
        !Object.hasOwn(defaults, "reading") &&
        (input.defaults?.ocr !== undefined ||
          previous.defaults?.ocr !== undefined)
      )
        defaults.ocr = input.defaults?.ocr ?? previous.defaults.ocr;
      if (
        defaults.ocr &&
        !cleaned.some(
          (m) => m.id === defaults.ocr && m.capabilities.includes("ocr"),
        )
      )
        throw new Error("请选择具备文字识别能力的 OCR 模型");
      for (const v of Object.values(defaults))
        if (v && !cleaned.some((m) => m.id === v))
          throw new Error("默认模型不存在");
      if (Object.hasOwn(defaults, "reading")) {
        const { canReadSources } = await import("../server/modelRoles.mjs");
        const { canUseModelFor } =
          await import("../server/modelCapabilities.mjs");
        for (const [role, label] of [
          ["analysis", "方案"],
          ["image", "图片生成与修改"],
          ["reading", "资料分析与识别"],
        ]) {
          const model = cleaned.find((m) => m.id === defaults[role]);
          if (
            model &&
            !(role === "reading"
              ? canReadSources(model)
              : canUseModelFor(model, role === "analysis" ? "text" : "image"))
          )
            throw new Error(`${label}所选模型不支持这项工作`);
        }
      }
      await atomic(settingsPath, { models: cleaned, defaults, modelGroups });
      return settings();
    }
    if (action === "settings.probe") {
      const { modelBaseUrl, forwardModel } =
        await import("../server/modelBridge.mjs");
      const draft = input.config || {};
      identifier(draft.id);
      const config = Object.fromEntries(
        [
          "id",
          "modelId",
          "protocol",
          "chatPath",
          "modelsPath",
          "imagePath",
          "imageEditPath",
          "imageAdapter",
          "connectionMode",
        ]
          .filter((key) => draft[key] !== undefined)
          .map((key) => [key, draft[key]]),
      );
      config.baseUrl = modelBaseUrl(draft.baseUrl, draft.protocol);
      const token =
        input.token ||
        ((await credentials?.list()) || []).find(
          (key) =>
            key.id === config.id &&
            credentialEndpoint(key.baseUrl) ===
              credentialEndpoint(config.baseUrl),
        )?.key;
      const result = await (probeForward || forwardModel)({
        config,
        token,
        action: input.kind === "models" ? "models" : "connection",
      });
      return {
        ok: result.ok,
        error: result.error,
        models: result.models,
        modelAvailable: result.modelAvailable,
        notice: result.notice,
        elapsedMs: result.elapsedMs,
      };
    }
    if (action === "settings.test") {
      const config = (await settings()).models.find(
        (m) => m.id === input.modelId,
      );
      if (!config) throw new Error("请先保存模型");
      const token = (await credentials.list()).find(
        (k) =>
          k.id === config.id &&
          credentialEndpoint(k.baseUrl) === credentialEndpoint(config.baseUrl),
      )?.key;
      const { forwardModel } = await import("../server/modelBridge.mjs");
      return forwardModel({ config, token, action: "connection" });
    }
    if (action === "settings.verify") {
      const config = (await settings()).models.find(
        (m) => m.id === input.modelId,
      );
      if (!config) throw new Error("请先保存模型配置");
      const capability = input.capability;
      if (!["text", "vision", "image", "edit", "ocr"].includes(capability))
        throw new Error("请选择能力");
      if (capability === "ocr" && config.modelId !== "glm-ocr")
        throw new Error("请选择 GLM-OCR 模型");
      const { detectModelCapabilities } =
        await import("../server/modelCapabilities.mjs");
      const detected = detectModelCapabilities(config);
      if (
        ["catalog", "provider"].includes(detected.source) &&
        !detected.capabilities.includes(capability)
      )
        throw new Error(
          "当前模型不支持这项能力，请选择对应模型；未发起服务商调用",
        );
      const probe = await sharp({
          create: {
            width: 128,
            height: 128,
            channels: 3,
            background: "#d52222",
          },
        })
          .png()
          .toBuffer(),
        source = "data:image/png;base64," + probe.toString("base64");
      const callId = uuid(),
        payload =
          capability === "ocr"
            ? {
                file:
                  "data:image/png;base64," +
                  (
                    await sharp(
                      Buffer.from(
                        '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="150"><rect width="600" height="150" fill="white"/><text x="25" y="95" fill="black" font-family="sans-serif" font-size="50">Twin Stars OCR 2026</text></svg>',
                      ),
                    )
                      .png()
                      .toBuffer()
                  ).toString("base64"),
              }
            : capability === "text"
              ? { prompt: "回复 EXACT_OK，不要其他内容" }
              : capability === "vision"
                ? {
                    prompt: "只用一个中文颜色词描述图片的主要颜色",
                    images: [source],
                  }
                : {
                    prompt:
                      capability === "edit"
                        ? "把参考图中的红色区域改为蓝色，保持整张图片的简单平涂形式。"
                        : "生成一张纯蓝色、无文字的正方形图片。",
                    images: capability === "edit" ? [source] : [],
                    size: "1024x1024",
                    count: 1,
                  };
      const result = await models.invoke({
        projectId: "capability-check",
        model: config,
        action:
          capability === "ocr"
            ? "ocr"
            : ["text", "vision"].includes(capability)
              ? "text"
              : "image",
        payload,
        callId,
        signal: AbortSignal.timeout(180000),
      });
      let passed = ["text", "vision"].includes(capability)
        ? capability === "text"
          ? /EXACT_OK/.test(result.text)
          : /红|red/i.test(result.text)
        : capability === "ocr" && /OCR\s*2026/i.test(result.text || "");
      if (result.images?.[0]) {
        const { readImageSource } = require("./image-files.cjs");
        const bytes = (await readImageSource(result.images[0])).bytes;
        const meta = await sharp(bytes).metadata();
        passed = !!(meta.width && meta.height);
      }
      const record = {
        modelId: config.id,
        configuration: digest(config),
        capability,
        passed,
        at: stamp(),
        callId,
      };
      await atomic(
        path.join(store.root, "capability-checks", callId + ".json"),
        record,
      );
      return record;
    }
    if (action === "workspace.backup") {
      if (runnerCount()) throw new Error("请暂停运行中的任务再备份");
      return { path: await store.backup() };
    }
    if (action.startsWith("library.") && action !== "library.apply")
      return library.call(action, input);
    if (action === "file.read") {
      const p = await store.get(input.projectId),
        file = p.files.find((f) => f.id === input.fileId);
      if (!file) throw new Error("文件不存在");
      const bytes = await store.bytes(file, input.version);
      if (input.download) return { file, data: bytes.toString("base64") };
      if (file.mime.startsWith("image/")) {
        const png = await sharp(bytes, { limitInputPixels: 80000000 })
          .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
          .png()
          .toBuffer();
        return {
          file,
          source: `data:image/png;base64,${png.toString("base64")}`,
        };
      }
      if (
        file.kind === "original" &&
        !file.mime.startsWith("text/") &&
        file.mime !== "application/json"
      ) {
        const source = p.sources.find((s) => s.fileId === file.id);
        return {
          file,
          content: source?.extractedId
            ? (
                await store.bytes(
                  p.files.find((f) => f.id === source.extractedId),
                )
              ).toString("utf8")
            : "此文件仅保留原件",
          readonly: true,
        };
      }
      return {
        file,
        content: bytes.toString("utf8"),
        readonly: file.kind !== "working" || file.name === "视觉方案.md",
      };
    }
    return exclusive(input.projectId, async (p) => {
      if (p.kind === "canvas" && action.startsWith("task.")) throw new Error("灵感画布与视觉制作独立，请在视觉制作项目中执行制作任务");
      if (action.startsWith("task.")) {
        if (p.archived || p.deleted) throw new Error("请先恢复项目再执行任务");
        if (
          !p.sessions.some(
            (s) => s.id === p.activeSessionId && !s.archived && !s.deleted,
          )
        )
          throw new Error("请先新建或恢复一个对话");
      }
      if (
        [
          "project.pin",
          "session.pin",
          "session.rename",
          "session.status",
          "project.status",
        ].includes(action)
      ) {
        const item = action.startsWith("session.")
          ? p.sessions.find((s) => s.id === input.sessionId)
          : p;
        if (!item) throw new Error("对话不存在");
        if (action.endsWith(".rename")) {
          const name = String(input.name || "").trim();
          if (!name || name.length > 120)
            throw new Error("名称不能为空，且不能超过 120 个字符");
          item.name = name;
        } else if (action.endsWith(".pin")) {
          if (typeof input.pinned !== "boolean")
            throw new Error("置顶状态无效");
          item.pinnedAt = input.pinned ? item.pinnedAt || stamp() : "";
        } else {
          if (!["active", "archived", "deleted"].includes(input.status))
            throw new Error("状态无效");
          item.archived = input.status === "archived";
          item.deleted = input.status === "deleted";
          if (action === "session.status") {
            const active = p.sessions
              .filter((s) => !s.archived && !s.deleted)
              .sort((a, b) =>
                (b.pinnedAt || "").localeCompare(a.pinnedAt || ""),
              );
            if (!active.some((s) => s.id === p.activeSessionId))
              p.activeSessionId = active[0]?.id || "";
          }
        }
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "file.metadata") {
        const file = p.files.find((f) => f.id === input.fileId);
        if (!file) throw new Error("文件不存在");
        if (input.label !== undefined) {
          const label = safeName(input.label);
          file.label = path.extname(label)
            ? label
            : label + path.extname(file.name);
        }
        if (input.status !== undefined) {
          if (!["active", "archived", "deleted"].includes(input.status))
            throw new Error("状态无效");
          file.archived = input.status === "archived";
          file.deleted = input.status === "deleted";
        }
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "files.export") {
        const files = p.files.filter((f) => input.fileIds?.includes(f.id));
        if (!files.length) throw new Error("请选择要导出的文件");
        const entries = {};
        for (const [index, file] of files.entries())
          entries[index + 1 + "-" + safeName(file.label || file.name)] =
            await store.bytes(file);
        const data = await new Promise((resolve, reject) =>
          zip(entries, (error, result) =>
            error ? reject(error) : resolve(result),
          ),
        );
        return {
          name: safeName(p.name) + "-素材.zip",
          data: Buffer.from(data).toString("base64"),
        };
      }
      if (action === "project.rename") {
        const name = String(input.name || "").trim();
        if (!name || name.length > 120)
          throw new Error("名称不能为空，且不能超过 120 个字符");
        p.name = name;
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "project.archive") {
        if (p.deleted) throw new Error("请从回收站恢复项目");
        p.archived = !p.archived;
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "session.create") {
        if (p.archived || p.deleted) throw new Error("请先恢复项目再新建对话");
        const s = {
          id: uuid(),
          name: String(input.name || (p.kind === "canvas" ? "灵感画布" : "制作对话")).slice(0, 80),
          messages: [],
          kind: p.kind === "canvas" ? "canvas" : "chat",
        };
        p.sessions.push(s);
        p.activeSessionId = s.id;
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "session.select") {
        if (p.archived || p.deleted) throw new Error("请先恢复项目");
        if (
          !p.sessions.some(
            (s) => s.id === input.sessionId && !s.archived && !s.deleted,
          )
        )
          throw new Error("对话不存在或已归档，请先恢复对话");
        p.activeSessionId = input.sessionId;
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "files.import") {
        if (!Array.isArray(input.files) || input.files.length > 200)
          throw new Error("每批最多 200 个文件");
        for (const item of input.files)
          await importBytes(p, {
            ...item,
            data: Buffer.from(item.data || "", "base64"),
            role: input.role,
          });
        if (p.run.state !== "intake") p.run.state = "awaiting_input";
        await runner.persist(p, "上传完成，可开始分析");
        return hydrate(p);
      }
      if (action === "file.create") {
        if (!/\.(md|json|txt)$/i.test(input.name || ""))
          throw new Error("工作文档支持 Markdown、JSON、TXT");
        if (p.files.some((f) => f.kind === "working" && f.name === input.name))
          throw new Error("同名工作文档已存在");
        if (input.name === "视觉方案.md" || input.name.startsWith("提示词/"))
          throw new Error("请通过图需建立方案和提示词");
        if (input.name === "图需.json") {
          if (!p.run.modelConfigs) await freezeModels(p);
          await runner.writePlan(p, JSON.parse(input.content), "创建图需");
        } else
          await store.put(p, {
            name: input.name,
            content: String(input.content || ""),
            mime: /\.json$/.test(input.name)
              ? "application/json"
              : "text/markdown",
          });
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "file.edit") return fileEdit(p, input);
      if (action === "file.restore") {
        const file = p.files.find((f) => f.id === input.fileId);
        if (file?.kind !== "working") throw new Error("只支持恢复工作文档");
        return fileEdit(p, {
          ...input,
          content: (await store.bytes(file, input.version)).toString("utf8"),
          reason: "恢复历史版本",
        });
      }
      if (action === "file.role") {
        const file = p.files.find((f) => f.id === input.fileId);
        if (!file || !ROLES.includes(input.role))
          throw new Error("资料用途无效");
        file.role = input.role;
        for (const f of p.files.filter((f) => f.sourceIds?.includes(file.id)))
          f.role = input.role;
        p.run.state = "awaiting_input";
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "file.retry") {
        const source = p.sources.find((s) => s.fileId === input.fileId);
        if (!source) throw new Error("原件不存在");
        const file = p.files.find((f) => f.id === source.fileId),
          data = await store.bytes(file);
        await importBytes(p, {
          name: file.label || file.name,
          data,
          role: file.role,
          retry: true,
        });
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "project.models") {
        await freezeModels(p, input.models);
        p.run.state = (await runner.getPlan(p)) ? "awaiting_plan" : "intake";
        await runner.persist(p);
        return hydrate(p);
      }
      if (action === "plan.selectDirection") {
        const plan = await runner.getPlan(p);
        if (!plan || input.signature !== planSignature(p, plan))
          throw new Error("方案已更新，请重新查看后选择方向");
        const direction = plan.directions?.find(
          (d) => d.id === input.directionId,
        );
        if (!direction) throw new Error("方案方向不存在");
        if (direction.id === plan.activeDirectionId) return hydrate(p);
        const before = Object.fromEntries(
          plan.slots.map((s) => [s.id, slotSignature(p, s)]),
        );
        const next = {
          ...plan,
          activeDirectionId: direction.id,
          style: direction.style,
          styleReason: direction.reason,
          slots: structuredClone(direction.slots),
          sampleSlotId: direction.sampleSlotId,
          sampleReason: direction.sampleReason,
        };
        const issues = validatePlan(next, p);
        if (issues.length) throw new Error(issues.join("\n"));
        p.run.slotImageModels = {};
        await runner.writePlan(p, next, `用户选择方案方向：${direction.title}`);
        p.run.affected = next.slots
          .filter((s) => before[s.id] !== slotSignature(p, s))
          .map((s) => s.id);
        p.run.state =
          p.run.mode === "documents" ? "documents_ready" : "awaiting_plan";
        runner.message(
          p,
          `已选择“${direction.title}”。${direction.reason}\n方案已保存，请查看并确认后再制作。`,
          "plan",
        );
        await runner.persist(p, "方案方向已更新，等待确认");
        return hydrate(p);
      }
      if (action === "task.message") {
        if (
          input.sessionId &&
          p.sessions.some(
            (s) => s.id === input.sessionId && !s.archived && !s.deleted,
          )
        )
          p.activeSessionId = input.sessionId;
        const text = String(input.text || "").trim();
        if (!text) throw new Error("请输入消息");
        if (p.projectMode === "chat") {
          const { prepareChatMessage } = require('./workflow-chat.cjs');
          const request = await prepareChatMessage(p, input, { store });
          await runner.persist(p);
          return runner.start(p, "ordinary", request);
        }
        const route = require("./workflow-message.cjs").routeMessage(
          text,
          { ...p, plan: await runner.getPlan(p) },
          input,
        );
        if (route.question) {
          p.sessions
            .find((s) => s.id === p.activeSessionId)
            .messages.push({ id: uuid(), role: "user", text, at: stamp() });
          runner.message(p, route.question);
          await runner.persist(p);
          return hydrate(p);
        }
        action = route.action;
        input = { ...input, ...route };
      }
      if (
        ["task.submit", "task.chat", "task.revise", "task.document"].includes(
          action,
        )
      ) {
        const text = String(input.text || "").trim();
        if (!text) throw new Error("请输入本次要求");
        p.sessions
          .find((s) => s.id === p.activeSessionId)
          .messages.push({ id: uuid(), role: "user", text, at: stamp() });
        if (!p.run.modelConfigs || action === "task.submit")
          await freezeModels(p);
        if (action === "task.submit") {
          p.run.goal = text;
          p.run.mode =
            input.mode === "documents" ||
            /(?:只|仅).{0,4}(?:方案|提示词)|不要.{0,3}(?:生图|出图)/.test(text)
              ? "documents"
              : input.mode === "single"
                ? "single"
                : "set";
          p.run.error = "";
        }
        // Older clients may send a cached composer selection. Global role
        // settings are authoritative, including when resuming an older task.
        delete input.analysisModelId;
        delete input.analysisModel;
        await runner.persist(p);
        return runner.start(
          p,
          action === "task.submit"
            ? "analyze"
            : action === "task.chat"
              ? "chat"
              : action === "task.document"
                ? "document"
                : "revise",
          { ...input, text },
        );
      }
      if (action === "task.confirmPlan") {
        const plan = await runner.getPlan(p);
        if (!plan || p.run.mode === "documents")
          throw new Error("当前任务不允许生图，请创建制作任务");
        const issues = validatePlan(plan, p);
        if (issues.length || p.run.gaps.length)
          throw new Error([...p.run.gaps, ...issues].join("\n"));
        const sig = planSignature(p, plan);
        if (input.signature !== sig)
          throw new Error("方案已更新，请重新查看后确认");
        await runner.configuration(p, "image");
        await runner.configuration(p, "vision");
        p.run.approvals.push({
          id: uuid(),
          kind: "plan",
          signature: sig,
          at: stamp(),
          actor: "user",
        });
        await runner.persist(p, "方案已确认");
        return runner.start(p, "sample");
      }
      if (action === "task.confirmSample") {
        const plan = await runner.getPlan(p),
          job = p.run.jobs.find((j) => j.id === input.jobId);
        if (
          !plan ||
          job?.status !== "completed" ||
          !job.basic?.ok ||
          job.slotId !== plan.sampleSlotId ||
          job.signature !==
            slotSignature(
              p,
              plan.slots.find((s) => s.id === job.slotId),
            )
        )
          throw new Error("请选择符合当前方案及尺寸的代表样图");
        const sig = planSignature(p, plan);
        if (
          input.signature !== sig ||
          !p.run.approvals.some((a) => a.kind === "plan" && a.signature === sig)
        )
          throw new Error("请先确认当前方案");
        p.run.approvals.push({
          id: uuid(),
          kind: "sample",
          jobId: job.id,
          planSignature: sig,
          at: stamp(),
          actor: "user",
        });
        p.run.styleAnchor = {
          jobId: job.id,
          fileId: job.fileId,
          version: p.files.find((f) => f.id === job.fileId).versions.at(-1).id,
        };
        await runner.persist(p, "样图已确认");
        return runner.start(p, "batch");
      }
      if (action === "task.resume") {
        const kind =
          p.run.resumeKind ||
          ([...p.run.approvals].reverse().some((a) => a.kind === "sample")
            ? "batch"
            : "analyze");
        return runner.start(p, kind, p.run.resumeInput || {});
      }
      if (action === "task.resolve") {
        const job = p.run.jobs.find((j) => j.id === input.jobId);
        if (!job || !["unknown", "recoverable"].includes(job.status))
          throw new Error("当前图片不需要人工核对结果");
        const note = String(input.note || "").trim();
        if (!note) throw new Error("请填写在服务商核对结果的依据");
        if (input.confirmedFailed !== true)
          throw new Error("只有明确确认原请求失败才能解除重试限制");
        job.status = "failed";
        job.error = "用户已核对服务商并确认原请求失败";
        job.manualOutcome = { actor: "user", at: stamp(), note };
        await runner.persist(p, "已记录人工核对结果；重试仍需明确操作");
        return hydrate(p);
      }
      if (action === "task.cancel") {
        p.run.state = "cancelled";
        await runner.persist(p, "任务已取消，资料和结果保留");
        return hydrate(p);
      }
      if (["task.retry", "task.check", "task.reconcile"].includes(action))
        return runner.start(p, action.split(".")[1], input);
      if (action === "image.decide") {
        const plan = await runner.getPlan(p);
        if (!["adopt", "reject", "withdraw"].includes(input.decision))
          throw new Error("采用操作无效");
        for (const id of input.jobIds || []) {
          const job = p.run.jobs.find((j) => j.id === id),
            slot = plan?.slots.find((s) => s.id === job?.slotId);
          if (!job || !slot) throw new Error("图片或图位不存在");
          if (
            input.decision === "adopt" &&
            (job.status !== "completed" ||
              !job.basic?.ok ||
              job.signature !== slotSignature(p, slot))
          )
            throw new Error("图片未完成、尺寸不符或依据已变化，不能采用");
          p.run.decisions.push({
            id: uuid(),
            slotId: slot.id,
            jobId: id,
            action: input.decision,
            signature: slotSignature(p, slot),
            at: stamp(),
            note: String(input.note || ""),
          });
        }
        await runner.persist(p, "已记录图片选择");
        return hydrate(p);
      }
      if (action === "project.export" || action === "delivery.export")
        return exportProject(
          p,
          action === "delivery.export",
          !!input.includeDocuments,
        );
      if (action === "project.open") {
        if (!shell) throw new Error("请在桌面版打开项目目录");
        await shell.openPath(store.projectRoot(p.id));
        return true;
      }
      if (action === "library.apply") {
        const rows = await read(libraryPath, []),
          item = rows.find(
            (v) => v.id === input.id && v.version === input.version,
          );
        if (!item || item.archived || item.deleted)
          throw new Error("库资料版本不可用");
        if (
          input.expectedRevision !== undefined &&
          input.expectedRevision !== p.revision
        )
          throw new Error("项目已变化，请重新预览应用影响");
        if (
          input.expectedLibraryVersion !== undefined &&
          rows.filter((v) => v.id === item.id).at(-1)?.version !==
            input.expectedLibraryVersion
        )
          throw new Error("库资料已更新，请重新预览");
        if (
          p.bindings.some((b) => b.id === item.id && b.version === item.version)
        )
          return hydrate(p);
        const role = item.type === "assets" ? "reference" : "training";
        const previousIds = new Set(
          p.files
            .filter(
              (f) =>
                (item.type === "brands"
                  ? f.binding?.type === "brands"
                  : f.binding?.id === item.id) && !f.superseded,
            )
            .map((f) => f.id),
        );
        for (const f of p.files)
          if (
            previousIds.has(f.id) ||
            f.sourceIds?.some((id) => previousIds.has(id))
          )
            f.superseded = true;
        p.bindings = p.bindings.filter((b) =>
          item.type === "brands" ? b.type !== "brands" : b.id !== item.id,
        );
        const body = libraryText(item);
        if (body) {
          const file = await importBytes(p, {
            name: safeName(item.name) + ".md",
            bindingId: item.id,
            data: Buffer.from(body),
            role,
          });
          file.superseded = false;
          file.binding = {
            id: item.id,
            version: item.version,
            type: item.type,
          };
        }
        for (const file of item.files) {
          if (
            item.type === "skills" &&
            /\.(exe|js|cjs|mjs|py|ps1|bat|cmd|sh)$/i.test(file.name)
          )
            continue;
          const added = await importBytes(p, {
            name: file.label || file.name,
            bindingId: item.id,
            data: await store.bytes(file),
            role,
          });
          added.superseded = false;
          for (const derived of p.files)
            if (derived.sourceIds?.includes(added.id))
              derived.superseded = false;
          added.binding = {
            id: item.id,
            version: item.version,
            type: item.type,
          };
        }
        p.bindings.push({
          id: item.id,
          version: item.version,
          name: item.name,
          type: item.type,
        });
        p.run.state = "awaiting_input";
        await runner.persist(p, "已引用指定资料版本，请核对并更新方案");
        return hydrate(p);
      }
      if (action === "project.reuse") {
        const next = await store.create(input.name || p.name + " · 新任务", p.projectMode);
        next.files = structuredClone(
          p.files
            .filter((f) => !f.canvas && f.kind !== "output")
            .map((f) => ({ ...f, versions: [f.versions.at(-1)] })),
        );
        for (const file of next.files) delete file.materialized;
        next.sources = structuredClone(p.sources);
        next.reusedFrom = p.id;
        next.bindings = structuredClone(p.bindings);
        next.run.modelIds = structuredClone(p.run.modelIds);
        const reusedPlan = await runner.getPlan(next);
        if (reusedPlan) {
          next.run.total = reusedPlan.slots.length;
          next.run.sampleSlotId = reusedPlan.sampleSlotId;
          next.run.style = reusedPlan.style || "";
          await freezeModels(next);
        }
        next.run.state = reusedPlan ? "awaiting_plan" : "intake";
        await runner.persist(next, "已复用资料，审批和运行记录未继承");
        return hydrate(next);
      }
      throw new Error("未注册的软件操作：" + action);
    });
  }
  function runnerCount() {
    return mutations.size + runner.count();
  }
  async function recover() {
    await ensureSeparateCanvases();
    for (const row of await store.list()) {
      const p = await store.get(row.id);
      let changed = false;
      for (const job of p.run.jobs)
        if (job.status === "submitting") {
          job.status = "unknown";
          job.error = "上次运行中断，请核对原请求";
          changed = true;
        }
      if (ACTIVE.includes(p.run.state)) {
        p.run.resumeKind ||=
          p.run.state === "producing"
            ? "batch"
            : p.run.state === "sampling"
              ? "sample"
              : "analyze";
        p.run.state = "paused";
        p.run.label = "上次任务中断，已完成内容保留";
        changed = true;
      }
      if (changed) await runner.persist(p);
    }
  }
  return {
    call,
    store,
    runner,
    recover,
    close: async () => {
      await restoring;
      await canvas.close();
      await library.close();
      await runner.close();
      await Promise.all([...mutations.values()].map((t) => t.done));
    },
    backup: () => store.backup("update"),
    importBytes,
    hydrate,
  };
}
module.exports = { createWorkflowService };
