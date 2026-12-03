import { it, expect } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { createModelCallLog } = createRequire(import.meta.url)(
  "../desktop/model-call-log.cjs",
);
it("bounds local history across concurrent completions and drops full prompt, images and tokens", async () => {
  const profile = await mkdtemp(path.join(tmpdir(), "model-call-log-"));
  try {
    const record = createModelCallLog(profile);
    await Promise.all(
      Array.from({ length: 35 }, (_, i) =>
        record({
          checkedAt: String(i),
          ok: false,
          httpStatus: 400,
          elapsedMs: 10,
          requestDetails: "safe metadata",
          providerDetail: "invalid image",
          token: "private-token",
          requestPrompt: "private-prompt",
          images: ["private-image"],
        }),
      ),
    );
    const raw = await readFile(
      path.join(profile, "model-call-diagnostics.json"),
      "utf8",
    );
    expect(raw).not.toContain("private-");
    const saved = JSON.parse(raw);
    expect(saved).toHaveLength(30);
    expect(saved.at(-1).checkedAt).toBe("34");
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
