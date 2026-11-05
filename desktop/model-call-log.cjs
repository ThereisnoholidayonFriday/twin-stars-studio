const fs = require("node:fs/promises");
const path = require("node:path");

// Bounded local diagnostics only; no tokens, request bodies, prompts or images.
function createModelCallLog(profile) {
  const file = path.join(profile, "model-call-diagnostics.json");
  let queue = Promise.resolve();
  return function record(result) {
    if (!result.requestDetails) return Promise.resolve();
    queue = queue
      .catch(() => {})
      .then(async () => {
        let entries = [];
        try {
          const stat = await fs.stat(file);
          if (stat.size < 512 * 1024) {
            const previous = JSON.parse(await fs.readFile(file, "utf8"));
            if (Array.isArray(previous)) entries = previous.slice(-29);
          }
        } catch {}
        entries.push({
          checkedAt: result.checkedAt,
          ok: result.ok === true,
          httpStatus: result.httpStatus,
          elapsedMs: result.elapsedMs,
          requestDetails: result.requestDetails.slice(0, 8000),
          providerDetail:
            typeof result.providerDetail === "string"
              ? result.providerDetail.slice(0, 2000)
              : undefined,
        });
        await fs.mkdir(profile, { recursive: true });
        await fs.writeFile(
          file + ".tmp",
          JSON.stringify(entries, null, 2),
          "utf8",
        );
        await fs.rename(file + ".tmp", file);
      })
      .catch(() => {}); // Logging must never fail a model call.
    return queue;
  };
}
module.exports = { createModelCallLog };
