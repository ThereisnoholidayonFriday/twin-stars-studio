import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
export function ciVersion(base, runNumber) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(base);
  const run = Number(runNumber);
  if (!match || !Number.isSafeInteger(run) || run < 1)
    throw new Error("Invalid release version or workflow run number");
  return `${match[1]}.${match[2]}.${Number(match[3]) + run}`;
}
if (
  process.env.GITHUB_ACTIONS === "true" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  pkg.version = ciVersion(pkg.version, process.env.GITHUB_RUN_NUMBER);
  await writeFile("package.json", JSON.stringify(pkg, null, 2) + "\n");
  console.log(`Release version: ${pkg.version}`);
}
