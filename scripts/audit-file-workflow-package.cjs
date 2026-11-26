const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const dependency = fs.readdirSync("node_modules/.pnpm").find(name => name.startsWith("@electron+asar@"));
const asar = require(path.resolve("node_modules/.pnpm", dependency, "node_modules/@electron/asar"));
const root = path.resolve(process.argv[2] || "build-cache/file-workflow-package-final/win-unpacked");
const archive = path.join(root, "resources/app.asar");
const names = asar.listPackage(archive).map(name => name.replace(/\\/g, "/").replace(/^\//, ""));
const problems = [];
const removed = ["desktop/agent-", "desktop/hermes", "desktop/mcp", "desktop/max-", "desktop/studio-max", "desktop/lovart", "node_modules/@modelcontextprotocol", "node_modules/@xyflow", "node_modules/react-konva", "node_modules/konva", "node_modules/tesseract.js", "node_modules/@huggingface"];
for (const name of names) if (removed.some(prefix => name.startsWith(prefix))) problems.push("Removed module packaged: " + name);
const expected = [];
function walk(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) walk(file);
    else expected.push(file.replace(/\\/g, "/"));
  }
}
walk("desktop"); walk("dist");
expected.push("package.json");
// Derive required modules from source, not archive contents: an omitted module
// must fail the audit even when the remaining packaged files match perfectly.
for (const name of fs.readdirSync("server")) {
  if (/\.(mjs|cjs)$/.test(name) && name !== "workflowDev.mjs") expected.push("server/" + name);
}
for (const file of expected) {
  if (!names.includes(file)) { problems.push("Missing file: " + file); continue; }
  const packaged = asar.extractFile(archive, file.split("/").join(path.sep));
  if (file === "package.json") {
    if (JSON.parse(packaged).version !== JSON.parse(fs.readFileSync(file)).version) problems.push("Version mismatch");
  } else if (!packaged.equals(fs.readFileSync(file))) problems.push("Different source: " + file);
}
const resources = path.join(root, "resources/studio-resources");
const extra = fs.readdirSync(resources);
if (extra.some(name => name !== "runtime")) problems.push("Unexpected extra resource root");
if (fs.readdirSync(path.join(resources, "runtime")).some(name => name !== "libreoffice")) problems.push("Unexpected runtime");
if (!fs.existsSync(path.join(resources, "runtime/libreoffice/program/soffice.exe"))) problems.push("Office reader missing");
for (const name of fs.readdirSync("docs/third-party")) {
  const source = path.join("docs/third-party", name);
  if (!fs.statSync(source).isFile()) continue;
  const installed = path.join(root, "resources/third-party-licenses", name);
  if (!fs.existsSync(installed) || !fs.readFileSync(installed).equals(fs.readFileSync(source)))
    problems.push("Missing or different license: " + name);
}
const report = { ok: !problems.length, checkedAt: new Date().toISOString(), comparedFiles: expected.length, asarSha256: crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex"), problems };
fs.mkdirSync("build-cache/refactor-audit", { recursive: true });
fs.writeFileSync("build-cache/refactor-audit/package-audit.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.ok ? 0 : 1;
