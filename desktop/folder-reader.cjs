const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { watch } = require("node:fs");
const { parseMaterial, imagePreview } = require("./local-materials.cjs");
const { assertMaterialSize } = require("./material-limits.cjs");
const { createDocumentReader } = require("./document-reader.cjs");
const { createSemanticIndex } = require("./semantic-index.cjs");
const TEXT = /\.(txt|md|csv|json|ya?ml|xlsx|docx|pptx|otf|ttf|pdf)$/i;
const IMAGE = /\.(png|jpe?g|webp|tiff?|bmp|gif)$/i;
const ignored = (name) =>
  name.startsWith(".") ||
  name.startsWith("~$") ||
  ["node_modules", "$RECYCLE.BIN", "System Volume Information"].includes(name);
const fingerprint = (s) => `${s.mtimeMs}:${s.ctimeMs}:${s.size}`;
const tick = () => new Promise((resolve) => setImmediate(resolve));
function createFolderReader(profile) {
  const documents = createDocumentReader(profile);
  const semantic = createSemanticIndex(profile, {
    check: (id) => selected(id),
    entries: async (id) => (await index(id)).entries,
  });
  let closed = false;
  const grantsFile = path.join(profile, "folder-access.json");
  let grants,
    loading,
    saving = Promise.resolve();
  const cache = new Map(),
    indexes = new Map(),
    jobs = new Map(),
    watchers = new Map();
  async function load() {
    if (!loading)
      loading = (async () => {
        try {
          grants = JSON.parse(await fs.readFile(grantsFile, "utf8"));
          if (!Array.isArray(grants)) throw new Error("格式无效");
        } catch (e) {
          if (e.code !== "ENOENT")
            throw new Error("文件夹授权记录无法读取，请检查本机数据。");
          grants = [];
        }
        return grants;
      })();
    return loading;
  }
  async function save(next) {
    const snapshot = JSON.stringify(next);
    saving = saving
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(profile, { recursive: true });
        await fs.writeFile(grantsFile + ".tmp", snapshot);
        await fs.rename(grantsFile + ".tmp", grantsFile);
      });
    await saving;
  }
  let mutation = Promise.resolve();
  function transact(fn) {
    const result = mutation.then(fn);
    mutation = result.catch(() => {});
    return result;
  }
  async function selected(id, scope) {
    const g = (await load()).find((g) => g.id === id);
    if (closed) throw new Error("资料后台已停止");
    if (!g || (scope && g.scope && g.scope !== scope))
      throw Object.assign(new Error("此文件夹尚未关联，请重新选择文件夹。"), { code: 'FOLDER_NOT_GRANTED', category: 'authorization' });
    return g;
  }
  function grant(input, scope) {
    return transact(async () => {
    if (typeof input !== "string" || !path.isAbsolute(input))
      throw new Error("请选择完整的本机文件夹路径。");
    const root = await fs.realpath(input);
    if (!(await fs.stat(root)).isDirectory())
      throw new Error("请指定文件夹，而不是单个文件。");
    await load();
    let g = grants.find(
      (g) => g.path === root && (g.scope || "") === (scope || ""),
    );
    if (!g) {
      g = {
        id: crypto.randomUUID(),
        name: path.basename(root),
        path: root,
        ...(scope ? { scope } : {}),
      };
      const next = [...grants, g];
      await save(next);
      grants = next;
      loading = Promise.resolve(grants);
    }
    return { ...g };
    });
  }
  async function resolve(id, relative = "", scope) {
    const g = await selected(id, scope);
    if (
      typeof relative !== "string" ||
      relative.length > 4096 ||
      path.isAbsolute(relative) ||
      relative.split(/[\\/]/).includes("..") ||
      /[\x00-\x1f]/.test(relative) ||
      relative.includes(":")
    )
      throw new Error("只允许读取关联文件夹内的相对路径。");
    const target = await fs.realpath(path.join(g.path, relative)),
      rel = path.relative(g.path, target);
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
      throw new Error("不能访问关联文件夹之外的文件。");
    return { target, selected: g };
  }
  async function parsed(id, relative, scope, jobCheck) {
    const { target } = await resolve(id, relative, scope),
      stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error("该路径不是文件，请先列出目录。");
    assertMaterialSize(target, stat.size);
    const version = fingerprint(stat),
      key = id + "|" + target + "|" + version;
    let data = cache.get(key);
    if (!data) {
      const bytes = await fs.readFile(target);
      const check = async () => {
        await selected(id, scope);
        if (closed) throw new Error("资料后台已停止");
        await jobCheck?.();
      };
      data = /\.pdf$/i.test(target)
        ? await documents.index(bytes, {
            id,
            key: relative + ":" + version,
            check,
          })
        : await parseMaterial(bytes, path.basename(target), {
            fullText: true,
            lazyImages: true,
          });
      await check();
      const weight =
        data.content.length * 2 +
        data.images.reduce((n, i) => n + (i.bytes?.length || 0), 0);
      if (weight <= 32 * 1024 * 1024) {
        if (cache.size >= 2) cache.delete(cache.keys().next().value);
        cache.set(key, data);
      }
    }
    await selected(id, scope);
    const latest = await resolve(id, relative, scope);
    if (
      latest.target !== target ||
      fingerprint(await fs.stat(target)) !== version
    )
      throw new Error("文件在读取时发生变化，请重新读取。");
    return { ...data, version };
  }
  const indexPath = (id) => path.join(profile, "folder-index", id + ".json");
  async function index(id) {
    await selected(id);
    if (!indexes.has(id)) {
      let data;
      try {
        data = JSON.parse(await fs.readFile(indexPath(id), "utf8"));
      } catch (e) {
        if (e.code !== "ENOENT") {
        }
      }
      if (data?.schema !== 2)
        data = {
          schema: 2,
          entries: [],
          revision: "",
          updatedAt: "",
          paused: !!data?.paused,
          state: "idle",
          error: "",
        };
      data.state = data.paused ? "paused" : "idle";
      indexes.set(id, data);
    }
    return indexes.get(id);
  }
  async function persist(id, data) {
    await selected(id);
    await fs.mkdir(path.dirname(indexPath(id)), { recursive: true });
    const temp = indexPath(id) + "." + crypto.randomUUID() + ".tmp";
    await fs.writeFile(temp, JSON.stringify(data));
    try {
      await selected(id);
      await fs.rename(temp, indexPath(id));
    } catch (e) {
      await fs.rm(temp, { force: true });
      throw e;
    }
  }
  function stopWatch(id) {
    const w = watchers.get(id);
    if (w) {
      w.watcher?.close();
      clearTimeout(w.debounce);
      clearInterval(w.timer);
      watchers.delete(id);
    }
  }
  async function observe(id) {
    if (watchers.has(id)) return;
    const g = await selected(id),
      data = await index(id);
    if (data.paused) return;
    const state = {};
    watchers.set(id, state);
    const start = () => {
      if (!watchers.has(id)) return;
      clearTimeout(state.debounce);
      state.debounce = setTimeout(() => sync(id).catch(() => {}), 1200);
      state.debounce.unref?.();
    };
    try {
      state.watcher = watch(
        g.path,
        { recursive: true, persistent: false },
        start,
      );
      state.watcher.on("error", start);
    } catch {}
    state.timer = setInterval(start, 60000);
    state.timer.unref?.();
  }
  async function sync(id) {
    const data = await index(id);
    if (data.paused) return data;
    if (jobs.has(id)) {
      jobs.get(id).again = true;
      return jobs.get(id).promise;
    }
    const job = { cancelled: false, again: false };
    jobs.set(id, job);
    job.promise = (async () => {
      data.state = "indexing";
      data.error = "";
      data.processed = 0;
      const next = [],
        old = new Map(data.entries.map((e) => [e.path, e]));
      let chars = 0,
        limited = false;
      const check = async () => {
        await selected(id);
        if (job.cancelled || data.paused) throw new Error("已暂停索引");
      };
      async function walk(relative = "") {
        await check();
        const { target } = await resolve(id, relative);
        const dir = await fs.opendir(target);
        for await (const ent of dir) {
          if (ignored(ent.name) || ent.isSymbolicLink()) continue;
          await check();
          const rel = path.join(relative, ent.name);
          if (ent.isDirectory()) {
            await walk(rel);
            if (limited) return;
            continue;
          }
          if (!ent.isFile()) continue;
          if (next.length >= 20000 || chars >= 20000000) {
            limited = true;
            return;
          }
          let entry;
          try {
            const { target: file } = await resolve(id, rel);
            const stat = await fs.stat(file),
              version = fingerprint(stat);
            entry = old.get(rel);
            if (!entry || entry.version !== version) {
              entry = {
                path: rel,
                version,
                kind: IMAGE.test(rel) ? "image" : "document",
                text: "",
                warnings: [],
              };
              if (TEXT.test(rel)) {
                const parsedFile = await parsed(id, rel, undefined, check);
                entry.text = parsedFile.content.slice(0, 2000000);
                entry.locations = parsedFile.locations.filter(
                  (l) => l.offset < 2000000,
                );
                entry.warnings = [...parsedFile.warnings];
                if (parsedFile.content.length > 2000000)
                  entry.warnings.push(
                    "本文件正文索引覆盖前 200 万字符，其余内容可分段读取。",
                  );
                entry.imageCount = parsedFile.images.length;
              } else if (!IMAGE.test(rel)) entry.error = "暂不支持解析此格式";
            }
          } catch (e) {
            entry = {
              path: rel,
              kind: IMAGE.test(rel) ? "image" : "document",
              text: "",
              error: e.message,
            };
          }
          await check();
          next.push(entry);
          chars += entry.text.length;
          data.processed = next.length;
          await tick();
        }
      }
      try {
        await walk();
        await check();
        const revision = crypto
          .createHash("sha256")
          .update(
            JSON.stringify(
              next
                .map((e) => [e.path, e.version, e.error])
                .sort((a, b) => a[0].localeCompare(b[0])),
            ),
          )
          .digest("hex");
        Object.assign(data, {
          entries: next,
          revision,
          updatedAt: new Date().toISOString(),
          state: "ready",
          limited,
          error: limited
            ? "资料超过本地索引容量，未扫描部分仍可按目录读取。"
            : "",
        });
        await persist(id, data);
      } catch (e) {
        data.state = data.paused ? "paused" : "error";
        data.error = e.message;
      } finally {
        jobs.delete(id);
        if (
          job.again &&
          !job.cancelled &&
          !data.paused &&
          grants.some((g) => g.id === id)
        )
          setImmediate(() => sync(id).catch(() => {}));
      }
      return data;
    })();
    return job.promise;
  }
  function summary(data) {
    return {
      state: data.state,
      paused: !!data.paused,
      revision: data.revision,
      updatedAt: data.updatedAt,
      processed: data.processed || 0,
      total: data.entries.length,
      failed: data.entries.filter((e) => e.error || e.warnings?.length).length,
      limited: !!data.limited,
      error: data.error,
    };
  }
  async function indexOcr(id, relative, version, result, check) {
    await jobs.get(id)?.promise;
    await check();
    const data = await index(id);
    let entry = data.entries.find(
      (e) => e.path === relative && e.version === version,
    );
    if (!entry) {
      // An OCR request can precede the first directory scan. Keep native text
      // from the rest of the document so this new entry is not a partial index.
      const native = TEXT.test(relative)
        ? await parsed(id, relative)
        : undefined;
      await check();
      entry = {
        path: relative,
        version,
        kind: IMAGE.test(relative) ? "image" : "document",
        text: native?.content.slice(0, 2000000) || "",
        warnings: [
          ...(native?.warnings || []),
          ...(native?.content.length > 2000000
            ? ["本文件正文索引覆盖前 200 万字符，其余内容可分段读取。"]
            : []),
        ],
        locations: native?.locations.filter((l) => l.offset < 2000000) || [],
        ocrKeys:
          native?.locations
            .filter((l) => l.ocr && l.page && l.end <= 2000000)
            .map((l) => `page:${l.page}`) || [],
      };
      data.entries = data.entries.filter((e) => e.path !== relative);
      data.entries.push(entry);
    }
    const key = result.page
      ? `page:${result.page}`
      : `image:${result.imageIndex}`;
    if (!(entry.ocrKeys || []).includes(key)) {
      const offset = entry.text.length;
      entry.text += `\n[${result.location}]\n${result.text}\n`;
      (entry.locations ||= []).push({
        offset,
        end: entry.text.length,
        label: result.location,
        page: result.page,
        ocr: true,
        imageIndex: result.imageIndex,
      });
      (entry.ocrKeys ||= []).push(key);
      entry.warnings = [
        ...entry.warnings.filter((w) => !w.includes("打开对应页后")),
        "含本机 OCR 内容，关键数字请核对原页。",
      ];
    }
    await check();
    await persist(id, data);
    for (const key of cache.keys())
      if (key.startsWith(id + "|")) cache.delete(key);
  }
  async function revoke(id, input) {
      await selected(id, input.scope);
      const next = grants.filter((g) => g.id !== id);
      try { await save(next); }
      catch (cause) {
        throw Object.assign(new Error('撤销未完成，原目录授权仍然有效；请修复保存问题后重试。' + (cause.message || ''), { cause }), { code: 'FOLDER_REVOKE_SAVE_FAILED', category: 'storage' });
      }
      grants = next;
      loading = Promise.resolve(grants);
      stopWatch(id);
      const job = jobs.get(id);
      if (job) job.cancelled = true;
      if (job) await job.promise;
      indexes.delete(id);
      for (const key of cache.keys())
        if (key.startsWith(id + "|")) cache.delete(key);
      await fs.rm(indexPath(id), { force: true });
      await documents.revoke(id);
      await semantic.revoke(id);
      return { revoked: true };
    }
  async function manage(id, input = {}) {
    if (input.action === "revoke") return transact(() => revoke(id, input));
    const g = await selected(id, input.scope);
    if (input.action === "claim")
      return { folder: await grant(g.path, input.scope) };
    const data = await index(id);
    if (input.action === "semantic_start") {
      if (!data.paused) await sync(id);
      await semantic.start(id, true);
    } else if (input.action === "semantic_pause") {
      await semantic.pause(id);
    } else if (input.action === "pause") {
      data.paused = true;
      stopWatch(id);
      const job = jobs.get(id);
      if (job) {
        job.cancelled = true;
        await job.promise;
      }
      data.state = "paused";
      await persist(id, data);
    } else if (input.action === "sync" || input.action === "resume") {
      data.paused = false;
      await observe(id);
      void sync(id).catch(() => {});
    } else if (input.action === "status") {
      await observe(id);
      if (!data.updatedAt && !jobs.has(id) && !data.paused)
        void sync(id).catch(() => {});
    } else throw new Error("不支持的资料管理操作");
    return { ...summary(data), semantic: await semantic.status(id) };
  }
  async function tool(id, input, scope) {
    if (!input || typeof input !== "object")
      throw new Error("文件工具参数无效。");
    await selected(id, scope);
    const relative = input.path || "",
      offset =
        Number.isInteger(input.offset) && input.offset >= 0 ? input.offset : 0;
    if (input.tool === "validate_sources") {
      if (!Array.isArray(input.sources) || input.sources.length > 100)
        throw new Error("来源数量无效");
      const results = [];
      for (const source of input.sources) {
        let valid = false;
        try {
          const { target } = await resolve(id, source.path, scope);
          valid = fingerprint(await fs.stat(target)) === source.version;
        } catch {}
        results.push({ ...source, valid });
      }
      return { sources: results };
    }
    if (input.tool === "list_files") {
      const { target } = await resolve(id, relative, scope);
      const entries = (await fs.readdir(target, { withFileTypes: true }))
        .filter((e) => !ignored(e.name) && !e.isSymbolicLink())
        .sort((a, b) => a.name.localeCompare(b.name));
      await selected(id, scope);
      return {
        path: relative,
        entries: entries.slice(offset, offset + 100).map((e) => ({
          name: e.name,
          path: path.join(relative, e.name),
          type: e.isDirectory() ? "directory" : "file",
        })),
        nextOffset: offset + 100 < entries.length ? offset + 100 : null,
        total: entries.length,
      };
    }
    if (
      [
        "search_content",
        "search_semantic",
        "search_files",
        "browse_files",
      ].includes(input.tool)
    ) {
      const data = await index(id);
      if (
        input.tool !== "browse_files" &&
        (typeof input.query !== "string" || !input.query.trim())
      )
        throw new Error("请输入搜索关键词。");
      if (!data.paused) await sync(id);
      await selected(id, scope);
      await observe(id);
      const query = String(input.query || "")
        .trim()
        .toLowerCase();
      const hits = [];
      let semanticResult;
      if (input.tool === "search_semantic") {
        try {
          semanticResult = await semantic.search(id, query, input.kind);
        } catch (e) {
          semanticResult = {
            matches: [],
            mode: "keyword-fallback",
            semantic: { ...(await semantic.status(id)), error: e.message },
          };
        }
        for (const hit of semanticResult.matches) {
          try {
            const { target } = await resolve(id, hit.path, scope);
            if (fingerprint(await fs.stat(target)) === hit.version)
              hits.push(hit);
          } catch {}
        }
      }
      for (const entry of data.entries) {
        if (input.kind && input.kind !== "all" && entry.kind !== input.kind)
          continue;
        const position = entry.text.toLowerCase().indexOf(query),
          nameMatch = entry.path.toLowerCase().includes(query);
        if (
          input.tool === "search_files"
            ? !nameMatch
            : query && position < 0 && !nameMatch
        )
          continue;
        // Indexes find candidates; live version validation prevents stale text from being returned.
        let valid = false;
        try {
          const { target } = await resolve(id, entry.path, scope);
          valid = fingerprint(await fs.stat(target)) === entry.version;
        } catch {}
        const location = entry.locations?.find(
          (l) =>
            l.offset <= Math.max(0, position) && l.end > Math.max(0, position),
        );
        if (
          hits.some(
            (h) =>
              h.path === entry.path &&
              h.version === entry.version &&
              h.snippet?.toLowerCase().includes(query),
          )
        )
          continue;
        hits.push({
          ...(input.tool === "search_semantic" ? { exact: true } : {}),
          path: entry.path,
          kind: entry.kind,
          version: entry.version,
          offset: Math.max(0, position - 100),
          location: location?.label,
          page: /\.pdf$/i.test(entry.path) ? location?.page : undefined,
          imageIndex: location?.imageIndex,
          ocr: location?.ocr,
          snippet: valid
            ? entry.text.slice(
                Math.max(0, position - 100),
                Math.max(0, position - 100) + 700,
              )
            : "",
          stale: !valid,
          error: entry.error,
          warnings: entry.warnings,
        });
      }
      await selected(id, scope);
      if (semanticResult)
        hits.sort(
          (a, b) =>
            Number(!!b.exact) - Number(!!a.exact) ||
            (a.nameMatch && b.nameMatch && a.path === b.path
              ? a.offset - b.offset
              : (b.score || 0) - (a.score || 0)),
        );
      return {
        matches: hits.slice(offset, offset + 40),
        nextOffset: offset + 40 < hits.length ? offset + 40 : null,
        total: hits.length,
        index: { ...summary(data), semantic: await semantic.status(id) },
        ...(semanticResult
          ? { mode: semanticResult.mode, semantic: semanticResult.semantic }
          : {}),
        note: "命中摘录是正文的一部分；需要完整依据请继续 read_file，图片需 open_image。",
      };
    }
    if (input.tool === "read_file" || input.tool === "open_image") {
      const { target } = await resolve(id, relative, scope),
        stat = await fs.stat(target),
        version = fingerprint(stat);
      const check = async () => {
        const current = await resolve(id, relative, scope);
        if (
          closed ||
          current.target !== target ||
          fingerprint(await fs.stat(target)) !== version
        )
          throw new Error("文件在读取时发生变化，请重新读取。");
      };
      if (!stat.isFile()) throw new Error("该路径不是文件。");
      assertMaterialSize(target, stat.size);
      if (/\.pdf$/i.test(relative)) {
        const result = await documents.page(await fs.readFile(target), {
          id,
          key: relative + ":" + version,
          page:
            input.page ??
            (input.tool === "open_image" ? (input.imageIndex ?? 0) + 1 : 1),
          preview: input.tool === "open_image",
          forceOcr: input.ocr === true,
          check,
        });
        if (result.ocr) await indexOcr(id, relative, version, result, check);
        const pageOffset = input.page ? offset : 0;
        return {
          ...result,
          path: relative,
          version,
          offset: pageOffset,
          ...(typeof result.text === "string"
            ? {
                text: result.text.slice(pageOffset, pageOffset + 12000),
                totalCharacters: result.text.length,
                nextOffset:
                  pageOffset + 12000 < result.text.length
                    ? pageOffset + 12000
                    : null,
              }
            : {}),
          ...(input.tool === "open_image"
            ? { imageIndex: result.page - 1 }
            : {}),
          note: "PDF 按页读取；nextPage 表示下一页，OCR 仅为识别结果，排版和图表请 open_image 查看原页。",
        };
      }
      const data = await parsed(id, relative, scope);
      if (input.tool === "read_file" && input.ocr === true) {
        const i = input.imageIndex ?? 0;
        if (!Number.isInteger(i) || !data.images[i])
          throw new Error("此文件没有对应图片，请先读取图片清单。");
        const result = await documents.image(data.images[i].bytes, {
          id,
          key: relative + ":" + version + ":image:" + i,
          check,
        });
        const location = `图片 ${i + 1}${data.images[i].location ? ` · ${data.images[i].location}` : ""} · OCR`;
        await indexOcr(
          id,
          relative,
          version,
          { ...result, location, imageIndex: i },
          check,
        );
        return {
          ...result,
          path: relative,
          version,
          location,
          imageIndex: i,
          offset,
          text: result.text.slice(offset, offset + 12000),
          nextOffset:
            offset + 12000 < result.text.length ? offset + 12000 : null,
          warnings: ["OCR 可能存在错字；关键数字请查看图片核对。"],
        };
      }
      if (input.tool === "read_file")
        return {
          path: relative,
          version: data.version,
          offset,
          text: data.content.slice(offset, offset + 12000),
          totalCharacters: data.content.length,
          nextOffset:
            offset + 12000 < data.content.length ? offset + 12000 : null,
          location: data.locations.find(
            (l) => l.offset <= offset && l.end > offset,
          )?.label,
          locations: data.locations
            .filter((l) => l.end > offset && l.offset < offset + 12000)
            .slice(0, 100),
          imageCount: data.images.length,
          imageOffset:
            Number.isInteger(input.imageOffset) && input.imageOffset >= 0
              ? input.imageOffset
              : 0,
          nextImageOffset:
            (input.imageOffset || 0) + 40 < data.images.length
              ? (input.imageOffset || 0) + 40
              : null,
          images: data.images
            .slice(
              Number.isInteger(input.imageOffset) && input.imageOffset >= 0
                ? input.imageOffset
                : 0,
              (Number.isInteger(input.imageOffset) && input.imageOffset >= 0
                ? input.imageOffset
                : 0) + 40,
            )
            .map((i, index) => ({
              index:
                index +
                (Number.isInteger(input.imageOffset) && input.imageOffset >= 0
                  ? input.imageOffset
                  : 0),
              name: i.name,
              location: i.location,
              width: i.width,
              height: i.height,
            })),
          warnings: data.warnings,
          note: "图片仅列出索引；open_image 才会发送实际图片。",
        };
      const i = input.imageIndex ?? 0;
      if (!Number.isInteger(i) || i < 0 || i >= data.images.length)
        throw new Error("图片索引不存在，请先 read_file 查看图片清单。");
      const image = await imagePreview(
        data.images[i].bytes,
        data.images[i].name,
        input.thumbnail === true ? 320 : 2048,
      );
      await check();
      return {
        path: relative,
        version: data.version,
        imageIndex: i,
        name: image.name,
        location: data.images[i].location || `图片 ${i + 1}`,
        width: image.width,
        height: image.height,
        image: image.source,
        warnings: data.warnings,
      };
    }
    throw new Error(
      "不支持的文件工具；只允许列目录、搜索、读取文件和查看图片。",
    );
  }
  async function close() {
    closed = true;
    for (const id of watchers.keys()) stopWatch(id);
    for (const job of jobs.values()) job.cancelled = true;
    await Promise.all([...jobs.values()].map((j) => j.promise));
    await documents.close();
    await semantic.close();
  }
  // Used only by trusted main-process material services, with the same grant checks.
  return { grant, tool, manage, resolve, close };
}
module.exports = { createFolderReader };
