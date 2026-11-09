import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { buildOnlineInstaller, compileNsis } from './build-online-installer.mjs';
const output = path.resolve('build-cache/online-installer-smoke');
await fs.mkdir(output, { recursive: true });
// Unique sandbox paths: no real installer registry keys, application data or shortcuts.
const marker = path.join(output, `executed-${Date.now()}.txt`), sentinel = path.join(output, 'existing-install-sentinel.txt');
await fs.writeFile(sentinel, 'existing installation remains untouched');
const probe = path.join(output, 'probe.exe'), source = path.join(output, 'probe.nsi');
await fs.writeFile(source, '\ufeff' + `Unicode true\nRequestExecutionLevel user\nName "Offline sandbox probe"\nOutFile "${probe}"\nSilentInstall silent\nSection\nFileOpen $0 "${marker}" w\nFileWrite $0 "executed after checksum"\nFileClose $0\nSetErrorLevel 0\nSectionEnd\n`);
await compileNsis(source, {});
let payload = probe, mode = 'valid', hits = 0, active;
const server = http.createServer(async (_req, res) => {
  hits++;
  if (mode === 'missing') { res.writeHead(404); res.end(); return; }
  if (mode === 'corrupt') { res.end('corrupted payload'); return; }
  if (mode === 'stall') { res.writeHead(200, { 'Content-Length': '999999' }); res.write('incomplete'); return; }
  const info = await fs.stat(payload);
  res.writeHead(200, { 'Content-Length': info.size, 'Content-Type': 'application/octet-stream' });
  const stream = createReadStream(payload); stream.pipe(res); res.on('close', () => stream.destroy());
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/payload.exe`;
async function run(executable, args = ['/S']) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: 'ignore' }); active = child;
    const timer = setTimeout(() => { child.kill(); reject(Error('Sandbox bootstrap timed out')); }, 90000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', code => { clearTimeout(timer); active = undefined; resolve(code); });
  });
}
try {
  const manifest = await buildOnlineInstaller({ output, version: '0.0.0-sandbox', payload, url, sandbox: true });
  const executable = path.join(output, manifest.installer.name);
  assert.equal(await run(executable), 0); assert.equal(await fs.readFile(marker, 'utf8'), 'executed after checksum');
  await fs.unlink(marker);
  mode = 'corrupt'; assert.equal(await run(executable), 3); await assert.rejects(fs.stat(marker));
  mode = 'missing'; assert.equal(await run(executable), 2); await assert.rejects(fs.stat(marker));
  mode = 'stall'; const before = hits, pending = run(executable);
  for (let n = 0; n < 200 && hits === before; n++) await new Promise(resolve => setTimeout(resolve, 20));
  assert(hits > before); active.kill(); await pending; await assert.rejects(fs.stat(marker));
  assert.equal(await fs.readFile(sentinel, 'utf8'), 'existing installation remains untouched');
  const report = { ok: true, bootstrapBytes: manifest.installer.size, verifiedPayloadExecuted: true, corruptRejected: true, unavailableRejected: true, interruptedBeforeExecution: true, existingFilesRetained: true };
  if (process.argv[2]) {
    const directory = path.resolve(process.argv[2]);
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url), { load } = createRequire(require.resolve('electron-updater'))('js-yaml');
    const metadata = load(await fs.readFile(path.join(directory, 'latest.yml'), 'utf8'));
    assert.equal(path.basename(metadata.path), metadata.path);
    payload = path.join(directory, metadata.path); mode = 'valid';
    const full = await buildOnlineInstaller({ directory, output: path.join(output, 'full'), version: metadata.version, payload, url, sandbox: true });
    const requestsBefore = hits;
    assert.equal(await run(path.join(output, 'full', full.installer.name), ['/S', '/VERIFYONLY']), 0);
    assert(hits > requestsBefore);
    report.fullPayloadBytes = full.payload.size; report.fullPayloadDownloadedAndVerified = true; report.realAppInstalled = false;
  }
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report));
} finally { active?.kill(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
