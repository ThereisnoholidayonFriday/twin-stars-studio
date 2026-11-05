import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const installedRoot = path.resolve(process.argv[2]);
const load = async file => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const runtime = await load(path.join(installedRoot, 'runtime/runtime-report.json'));
const desktop = await load(path.join(installedRoot, 'desktop/report.json'));
const packaged = await load('build-cache/skill-package-report.json');
const ui = await load('build-cache/skills-ui-smoke/report.json');
const web = await load('build-cache/web-reader-smoke/report.json');
for (const item of [runtime, desktop, packaged, ui, web]) assert.equal(item.ok, true);
assert.deepEqual(desktop.errors, []);
assert.equal(desktop.packaged, true);
assert.equal(path.resolve(packaged.root).toLowerCase(), path.join(installedRoot, 'app').toLowerCase());
const testLog = await fs.readFile('build-cache/final-test.log', 'utf8');
assert.match(testLog, /533 passed/);
const release = path.resolve('release/skill-beta-final');
const installer = path.join(release, 'Twin-Stars-Studio-Skills-0.1.28-beta.1-x64-Setup.exe');
const bytes = await fs.readFile(installer);
const report = {
  ok: true, completedAt: new Date().toISOString(), appVersion: desktop.appVersion,
  skillVersion: packaged.skillVersion, installer, bytes: bytes.length,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  installedExecutable: path.join(installedRoot, 'app/Twin Stars Studio.exe'),
  automatedTests: { files: 63, passed: 533, maxProviderResponses: 'synthetic; canonical Python controller is real' },
  runtime, desktop, packaged, ui, web,
  notLiveValidated: ['Paid model API image generation', 'User Lovart MCP connection and image generation', 'Real Photoshop layered source delivery'],
  published: false,
};
await fs.writeFile(path.join(release, '验收记录.json'), JSON.stringify(report, null, 2));
await fs.writeFile('build-cache/installed-skill-beta-report.json', JSON.stringify(report, null, 2));
await fs.copyFile('docs/skills-test-guide.txt', path.join(release, '使用说明.txt'));
await fs.writeFile(path.join(release, 'SHA256.txt'), `${report.sha256}  ${path.basename(installer)}\n`);
console.log(JSON.stringify({ ok: true, appVersion: report.appVersion, bytes: report.bytes, sha256: report.sha256 }));
