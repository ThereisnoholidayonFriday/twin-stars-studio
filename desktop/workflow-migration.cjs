const fs = require("node:fs/promises");
const path = require("node:path");
const { atomic, read } = require("./service-storage.cjs");
const { uuid, stamp } = require("./workflow-store.cjs");
const clean = (value) =>
  JSON.parse(
    JSON.stringify(value, (key, v) =>
      /^(apiKey|key|token|password|secret)$/i.test(key) ? undefined : v,
    ),
  );
async function migrate({
  state,
  ids,
  profile,
  store,
  importBytes,
  runner,
  libraryPath,
}) {
  state = state?.state || state;
  if (!Array.isArray(state?.projects) || !Array.isArray(ids))
    throw new Error("旧工作空间格式无效");
  const backup = path.join(
    profile,
    "legacy-backups",
    stamp().replace(/[:.]/g, "-"),
  );
  await atomic(path.join(backup, "workspace.json"), clean(state));
  const report = { backup, projects: [], missing: [] };
  async function imageBytes(source) {
    if (typeof source !== "string") return null;
    if (/^data:image\/[\w.+-]+;base64,/.test(source))
      return Buffer.from(source.slice(source.indexOf(",") + 1), "base64");
    const match =
      /^twin-stars:\/\/studio\/material-images\/([a-f0-9]{64}\.(png|jpg|webp|gif|bmp|avif))$/.exec(
        source,
      );
    if (match) {
      const original = path.join(profile, "material-images", match[1]);
      try {
        const bytes = await fs.readFile(original);
        await fs.mkdir(path.join(backup, "material-images"), {
          recursive: true,
        });
        await fs.writeFile(
          path.join(backup, "material-images", match[1]),
          bytes,
        );
        return bytes;
      } catch {
        return null;
      }
    }
    return null;
  }
  const migrated = await read(path.join(store.root, "migrations.json"), []);
  for (const old of state.projects.filter((p) => ids.includes(p.id))) {
    if (migrated.includes(old.id)) {
      report.projects.push({ oldId: old.id, skipped: true });
      continue;
    }
    const p = await store.create(old.name + " · 导入");
    await store.put(p, {
      name: "旧项目历史.json",
      content: JSON.stringify(clean(old), null, 2),
      kind: "extracted",
      mime: "application/json",
    });
    for (const asset of old.assets || []) {
      const bytes = await imageBytes(asset.url);
      if (bytes) {
        const file = await importBytes(p, {
          name: (asset.name || asset.id) + ".png",
          data: bytes,
          role: asset.materialRole || "reference",
        });
        file.legacy = { id: asset.id, status: asset.status };
      } else
        report.missing.push({
          project: old.name,
          name: asset.name,
          source: asset.url?.startsWith("data:")
            ? "损坏的图片"
            : asset.url || "缺少来源",
        });
    }
    for (const document of [
      ...(old.documents || []),
      ...(old.brandDocuments || []),
    ]) {
      if (document.content)
        await importBytes(p, {
          name: (document.name || "旧文档") + ".md",
          data: Buffer.from(document.content),
          role: document.materialRole || "custom",
        });
      report.missing.push({
        project: old.name,
        name: document.name,
        source:
          document.folderSource?.path ||
          document.relativePath ||
          "旧项目仅保存提取正文；需要时重新上传原件",
      });
    }
    if (old.requirements?.length)
      await importBytes(p, {
        name: "旧图需.json",
        data: Buffer.from(JSON.stringify(old.requirements, null, 2)),
        role: "requirements",
      });
    if (old.brandRules)
      await store.put(p, { name: "项目规则.md", content: old.brandRules });
    p.sessions = [
      {
        id: uuid(),
        name: "导入会话",
        messages: (old.messages || []).map((m) => ({
          id: uuid(),
          role: m.role === "user" ? "user" : "assistant",
          text: String(m.text || m.content || ""),
          at: m.createdAt || stamp(),
        })),
      },
      ...(old.conversations || []).map((c) => ({
        id: uuid(),
        name: c.name || "历史会话",
        messages: (c.messages || []).map((m) => ({
          id: uuid(),
          role: m.role === "user" ? "user" : "assistant",
          text: String(m.text || m.content || ""),
          at: m.createdAt || stamp(),
        })),
      })),
    ];
    p.activeSessionId = p.sessions[0].id;
    p.legacyId = old.id;
    await store.put(p, {
      name: "迁移说明.md",
      content:
        "# 迁移说明\n\n旧画布、Max、群聊记录在旧项目历史.json 中归档，不能恢复执行。\n\n" +
        report.missing
          .filter((m) => m.project === old.name)
          .map((m) => `- ${m.name}：${m.source}`)
          .join("\n"),
    });
    await runner.persist(p, "旧资料已导入，请核对图需及产品依据");
    report.projects.push({ oldId: old.id, id: p.id, name: p.name });
    migrated.push(old.id);
    await atomic(path.join(store.root, "migrations.json"), migrated);
  }
  const library = await read(libraryPath, []);
  for (const brand of state.brands || []) {
    if (!library.some((i) => i.legacyId === brand.id && i.type === "brands")) {
      const files = [];
      for (const document of [
        ...(brand.brandDocuments || []).map((d) => ({ ...d, group: "manual" })),
        ...(brand.brandFontDocuments || []).map((d) => ({
          ...d,
          group: "font",
        })),
        ...(brand.brandLogoDocuments || []).map((d) => ({
          ...d,
          group: "logo",
        })),
      ]) {
        if (document.content) {
          const blob = await store.object(Buffer.from(document.content));
          files.push({
            id: uuid(),
            name: uuid() + ".md",
            label: (document.name || "品牌文档") + ".md",
            group: document.group,
            mime: "text/markdown",
            kind: "original",
            role: "training",
            sourceIds: [],
            versions: [{ id: uuid(), ...blob, createdAt: stamp() }],
          });
        }
        for (const image of document.reading?.images || []) {
          const bytes = await imageBytes(image.source);
          if (bytes) {
            const blob = await store.object(bytes);
            files.push({
              id: uuid(),
              name: uuid() + ".png",
              label: image.name || document.name,
              group: document.group,
              mime: "image/png",
              kind: "original",
              role: "training",
              sourceIds: [],
              versions: [{ id: uuid(), ...blob, createdAt: stamp() }],
            });
          }
        }
        report.missing.push({
          name: document.name,
          source: "品牌资料保留可读正文与嵌图；旧原件或字体文件需要重新上传",
        });
      }
      library.push({
        id: uuid(),
        legacyId: brand.id,
        type: "brands",
        name: brand.brand || "导入品牌",
        text: brand.brandRules || "",
        metadata: {
          layout: brand.brandGuidance?.layout || "",
          colors: brand.brandGuidance?.colors || "",
        },
        archived: !!brand.archivedAt,
        tags: "旧工作空间",
        category: "导入",
        version: 1,
        files,
        createdAt: stamp(),
        updatedAt: stamp(),
      });
    }
  }
  for (const prompt of state.promptLibrary || [])
    if (
      !library.some((i) => i.legacyId === prompt.id && i.type === "prompts")
    ) {
      const files = [];
      if (prompt.preview) {
        const bytes = await imageBytes(prompt.preview);
        if (bytes) {
          const blob = await store.object(bytes);
          files.push({
            id: uuid(),
            name: "参考图.png",
            mime: "image/png",
            group: "reference",
            kind: "original",
            role: "reference",
            sourceIds: [],
            versions: [{ id: uuid(), ...blob, createdAt: stamp() }],
          });
        }
      }
      library.push({
        id: uuid(),
        legacyId: prompt.id,
        type: "prompts",
        name: prompt.title,
        text: prompt.prompt || "",
        metadata: {
          kind: prompt.kind || "prompt",
          negativePrompt: prompt.negativePrompt || "",
          notes: prompt.notes || "",
          favorite: !!prompt.favorite,
          sourceTool: prompt.sourceTool || "",
          sourceUrl: prompt.sourceUrl || "",
        },
        deleted: !!prompt.deletedAt,
        tags: (prompt.tags || []).join("，"),
        category: prompt.category || "导入",
        version: 1,
        files,
        createdAt: stamp(),
        updatedAt: stamp(),
      });
    }
  for (const asset of state.sharedAssets || []) {
    if (library.some((i) => i.legacyId === asset.id && i.type === "assets"))
      continue;
    const bytes = await imageBytes(asset.url);
    if (!bytes) {
      report.missing.push({ name: asset.name, source: "资产库原图缺失" });
      continue;
    }
    const blob = await store.object(bytes);
    library.push({
      id: uuid(),
      legacyId: asset.id,
      type: "assets",
      name: asset.name,
      text: asset.prompt || "",
      tags: (asset.tags || []).join("，"),
      metadata: {
        folder:
          (state.assetFolders || []).find((f) => f.id === asset.folderId)
            ?.name || "",
        sourceProjectName: asset.sourceProjectName || "",
      },
      archived: !!asset.archivedAt,
      deleted: !!asset.deletedAt,
      category:
        (state.assetCategories || []).find((c) => c.id === asset.categoryId)
          ?.name ||
        (state.assetFolders || []).find((f) => f.id === asset.folderId)?.name ||
        "导入",
      version: 1,
      files: [
        {
          id: uuid(),
          name: uuid() + ".png",
          label: asset.name,
          mime: "image/png",
          kind: "original",
          role: "reference",
          sourceIds: [],
          versions: [{ id: uuid(), ...blob, createdAt: stamp() }],
        },
      ],
      createdAt: stamp(),
      updatedAt: stamp(),
    });
  }
  await atomic(libraryPath, library);
  await atomic(path.join(backup, "migration-report.json"), report);
  return report;
}
module.exports = { migrate };
