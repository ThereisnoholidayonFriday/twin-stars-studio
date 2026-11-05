import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(
  await fs.readFile(path.join(root, "desktop/semantic-model.json"), "utf8"),
);
for (const [file, expected] of Object.entries(manifest.files)) {
  const target = path.join(root, "resources/semantic-model", file);
  const hash = (data) => crypto.createHash("sha256").update(data).digest("hex");
  try {
    if (hash(await fs.readFile(target)) === expected) continue;
  } catch {}
  console.log(`Preparing local semantic model: ${file}`);
  const response = await fetch(
    `https://huggingface.co/${manifest.model}/resolve/${manifest.revision}/${file}`,
    { signal: AbortSignal.timeout(600000) },
  );
  if (!response.ok)
    throw new Error(`Model download failed: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (hash(data) !== expected)
    throw new Error(`Model checksum mismatch: ${file}`);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target + ".tmp", data);
  await fs.rename(target + ".tmp", target);
}
console.log("Local semantic model verified.");
