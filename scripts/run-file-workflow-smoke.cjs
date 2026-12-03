const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { assertElectronTestHost } = require("./lib/electron-smoke-runner.cjs");
assertElectronTestHost();
const packaged = process.argv.includes("--packaged");
const output = path.resolve(
  packaged ? "build-cache/file-workflow-packaged-ui" : "build-cache/file-workflow-ui",
  new Date().toISOString().replace(/[:.]/g, "-"),
);
fs.mkdirSync(output, { recursive: true });
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const logs = fs.openSync(path.join(output, "electron.log"), "w");
const child = spawn(
  packaged ? path.resolve("build-cache/file-workflow-package-final/win-unpacked/Twin Stars Studio.exe") : require("electron"),
  [...(packaged ? [] : ["."]), "--smoke-test", "--smoke-output=" + output],
  { env, windowsHide: true, stdio: ["ignore", logs, logs] },
);
const timer = setTimeout(() => {
  child.kill();
}, 120000);
child.on("error", (error) => {
  clearTimeout(timer);
  console.error(error.message);
  process.exitCode = 1;
});
child.on("close", (code) => {
  clearTimeout(timer);
  fs.closeSync(logs);
  let report;
  try {
    report = JSON.parse(
      fs.readFileSync(path.join(output, "report.json"), "utf8"),
    );
  } catch {}
  const ok = code === 0 && report?.ok === true;
  console.log(
    JSON.stringify(
      {
        ok,
        exitCode: code,
        output,
        stages: report?.stages,
        errors: report?.errors,
      },
      null,
      2,
    ),
  );
  process.exitCode = ok ? 0 : 1;
});
