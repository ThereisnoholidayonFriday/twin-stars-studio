const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createReadStream } = require('node:fs');
const { spawn, execFile } = require('node:child_process');
const assert = require('node:assert/strict');
const { assertElectronTestHost } = require('./lib/electron-smoke-runner.cjs');
const prepared = path.resolve(__dirname, '../build-cache/workspace-memory-local-20261119-r2');
async function hash(file) { const h = crypto.createHash('sha256'); for await (const c of createReadStream(file)) h.update(c); return h.digest('hex'); }
(async () => {
  assertElectronTestHost();
  const manifest = JSON.parse(await fs.readFile(path.join(prepared, 'source.json')));
  const output = path.join(prepared, 'candidate-check');
  await fs.mkdir(output);
  const archive = path.join(prepared, 'candidate/resources/app.asar');
  assert.equal(await hash(archive), manifest.asarSha256);
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const out = await fs.open(path.join(output, 'stdout.log'), 'w'), err = await fs.open(path.join(output, 'stderr.log'), 'w');
  let outcome;
  try { outcome = await new Promise((resolve, reject) => {
    const child = spawn(path.join(prepared, 'candidate/Twin Stars Studio.exe'), ['--smoke-test', '--smoke-output=' + output], { windowsHide: true, env, stdio: ['ignore', out.fd, err.fd] });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {}); }, 120000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (exitCode, signal) => { clearTimeout(timer); resolve({ exitCode, signal, timedOut }); });
  }); } finally { await out.close(); await err.close(); }
  const smoke = JSON.parse(await fs.readFile(path.join(output, 'report.json')));
  const report = { ok: outcome.exitCode === 0 && !outcome.timedOut && smoke.ok === true, ...outcome, asarSha256: await hash(archive), reportSha256: await hash(path.join(output, 'report.json')), checkedAt: new Date().toISOString() };
  await fs.writeFile(path.join(prepared, 'candidate-smoke-result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, checks: smoke })); assert(report.ok, 'Candidate smoke failed');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
