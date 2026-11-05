const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const encoder = require("./semantic-encoder.cjs");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const LIMIT = 12000;
// Bound chunks and preserve page/paragraph/cell locations instead of mixing pages.
function chunks(entries) {
  const result = [];
  let limited = false;
  outer: for (const entry of entries) {
    if (!entry.text || !entry.version || entry.error) continue;
    const locations = [...(entry.locations || [])].sort(
      (a, b) => a.offset - b.offset,
    );
    let locationIndex = 0;
    const boundaries = [
      ...new Set([
        0,
        ...(entry.locations || [])
          .filter((l) => l.page || l.ocr)
          .flatMap((l) => [l.offset, l.end]),
        entry.text.length,
      ]),
    ]
      .filter((n) => n >= 0 && n <= entry.text.length)
      .sort((a, b) => a - b);
    for (let b = 0; b < boundaries.length - 1; b++) {
      const end = boundaries[b + 1];
      for (let start = boundaries[b]; start < end; start += 360) {
        const text = entry.text.slice(start, Math.min(start + 440, end));
        if (!text.trim()) continue;
        if (result.length >= LIMIT) {
          limited = true;
          break outer;
        }
        while (
          locationIndex + 1 < locations.length &&
          locations[locationIndex].end <= start
        )
          locationIndex++;
        const candidate = locations[locationIndex];
        const loc =
          candidate && candidate.offset <= start && candidate.end > start
            ? candidate
            : undefined;
        result.push({
          key: hash(JSON.stringify([entry.path, entry.version, start, text])),
          path: entry.path,
          version: entry.version,
          kind: entry.kind,
          offset: start,
          text,
          location: loc?.label,
          page: /\.pdf$/i.test(entry.path) ? loc?.page : undefined,
          imageIndex: loc?.imageIndex,
          ocr: loc?.ocr,
          warnings: entry.warnings,
        });
        if (start + 440 >= end) break;
      }
    }
  }
  return { chunks: result, limited };
}
function createSemanticIndex(
  profile,
  { check, entries, embed = encoder.encode, modelKey = encoder.modelKey },
) {
  const states = new Map(),
    jobs = new Map();
  let closed = false;
  const filename = (id) => path.join(profile, "folder-semantic", id + ".json");
  const guard = async (id) => {
    if (closed) throw new Error("资料后台已停止");
    await check(id);
  };
  async function state(id) {
    await guard(id);
    if (!states.has(id)) {
      let saved;
      try {
        saved = JSON.parse(await fs.readFile(filename(id), "utf8"));
      } catch {}
      await guard(id);
      if (states.has(id)) return states.get(id);
      const rows =
        saved?.modelKey === modelKey && Array.isArray(saved.rows)
          ? saved.rows
              .filter(
                (r) =>
                  typeof r.key === "string" &&
                  typeof r.vector === "string" &&
                  Buffer.from(r.vector, "base64").length ===
                    encoder.dimensions * 4,
              )
              .slice(0, LIMIT)
          : [];
      states.set(id, {
        rows,
        state: saved?.paused
          ? "paused"
          : rows.length && rows.length >= (saved?.total || rows.length)
            ? "ready"
            : "idle",
        paused: !!saved?.paused,
        total: saved?.modelKey === modelKey ? saved.total || rows.length : 0,
        error: "",
        limited: !!saved?.limited,
      });
    }
    return states.get(id);
  }
  const summary = (s) => ({
    state: s.state,
    paused: s.paused,
    processed: s.rows.length,
    total: s.total,
    limited: s.limited,
    error: s.error,
  });
  async function persist(id, s) {
    await guard(id);
    await fs.mkdir(path.dirname(filename(id)), { recursive: true });
    const tmp = filename(id) + "." + crypto.randomUUID() + ".tmp";
    await fs.writeFile(
      tmp,
      JSON.stringify({
        modelKey,
        rows: s.rows,
        paused: s.paused,
        limited: s.limited,
        total: s.total,
      }),
    );
    try {
      await guard(id);
      await fs.rename(tmp, filename(id));
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
  }
  async function start(id, resume = false) {
    const s = await state(id);
    if (resume) s.paused = false;
    if (s.paused || jobs.has(id)) return summary(s);
    const job = { cancelled: false };
    jobs.set(id, job);
    s.state = "building";
    s.error = "";
    job.promise = (async () => {
      try {
        const data = chunks(await entries(id));
        await guard(id);
        const old = new Map(s.rows.map((r) => [r.key, r]));
        if (
          s.rows.length === data.chunks.length &&
          data.chunks.every((c) => old.has(c.key)) &&
          s.limited === data.limited
        ) {
          s.total = data.chunks.length;
          s.state = "ready";
          return;
        }
        s.total = data.chunks.length;
        s.limited = data.limited;
        s.rows = data.chunks
          .filter((c) => old.has(c.key))
          .map((c) => ({ ...c, vector: old.get(c.key).vector }));
        const missing = data.chunks.filter((c) => !old.has(c.key));
        for (let i = 0; i < missing.length; i += 4) {
          await guard(id);
          if (job.cancelled || s.paused) break;
          const batch = missing.slice(i, i + 4);
          const vectors = await embed(batch.map((c) => c.text));
          await guard(id);
          if (job.cancelled || s.paused) break;
          batch.forEach((c, n) => {
            if (
              vectors[n]?.length !== encoder.dimensions ||
              vectors[n].some((v) => !Number.isFinite(v))
            )
              throw new Error("语义向量无效");
            const array = new Float32Array(vectors[n]);
            s.rows.push({
              ...c,
              vector: Buffer.from(array.buffer).toString("base64"),
            });
          });
          if (i % 80 === 0) await persist(id, s);
          await new Promise((resolve) => setImmediate(resolve));
        }
        await persist(id, s);
        s.state = s.paused || job.cancelled ? "paused" : "ready";
      } catch (e) {
        s.state = "error";
        s.error = e.message;
      } finally {
        jobs.delete(id);
      }
    })();
    return summary(s);
  }
  async function search(id, query, kind) {
    const s = await state(id);
    // Refresh versions/chunks on every search. Already encoded text is reused.
    await start(id);
    const current = new Map(
      chunks(await entries(id)).chunks.map((c) => [c.key, c]),
    );
    const rows = s.rows.filter(
      (r) => current.has(r.key) && (!kind || kind === "all" || r.kind === kind),
    );
    if (!rows.length)
      return { matches: [], semantic: summary(s), mode: "keyword-fallback" };
    const [q] = await embed([query.slice(0, 2000)], true);
    await guard(id);
    const matches = rows
      .map((row) => {
        const bytes = Buffer.from(row.vector, "base64");
        let score = 0;
        for (let i = 0; i < q.length; i++)
          score += q[i] * bytes.readFloatLE(i * 4);
        const nameMatch = row.path.toLowerCase().includes(query.toLowerCase());
        const exact =
          row.text.toLowerCase().includes(query.toLowerCase()) || nameMatch;
        const { vector, key, text, ...source } = row;
        return { ...source, snippet: text, score, exact, nameMatch };
      })
      .sort(
        (a, b) =>
          Number(b.exact) - Number(a.exact) ||
          (a.nameMatch && b.nameMatch && a.path === b.path
            ? a.offset - b.offset
            : b.score - a.score),
      )
      .slice(0, 40);
    return {
      matches,
      semantic: summary(s),
      mode:
        s.rows.length >= s.total && !s.limited ? "hybrid" : "hybrid-partial",
    };
  }
  async function pause(id) {
    const s = await state(id);
    s.paused = true;
    const job = jobs.get(id);
    if (job) {
      job.cancelled = true;
      await job.promise;
    }
    s.state = "paused";
    await persist(id, s);
    return summary(s);
  }
  async function revoke(id) {
    const job = jobs.get(id);
    if (job) {
      job.cancelled = true;
      await job.promise;
    }
    states.delete(id);
    await fs.rm(filename(id), { force: true });
  }
  async function close() {
    closed = true;
    for (const j of jobs.values()) j.cancelled = true;
    await Promise.all([...jobs.values()].map((j) => j.promise));
    await encoder.close();
  }
  return {
    start,
    search,
    pause,
    revoke,
    close,
    status: async (id) => summary(await state(id)),
  };
}
module.exports = { createSemanticIndex, chunks };
