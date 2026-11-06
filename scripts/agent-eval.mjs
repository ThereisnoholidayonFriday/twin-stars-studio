import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
const output = path.resolve('build-cache/agent-eval', new Date().toISOString().replace(/[:.]/g, '-'));
await fs.mkdir(output, { recursive: true });
const packageInfo = JSON.parse(await fs.readFile('package.json', 'utf8'));
const skill = JSON.parse(await fs.readFile('resources/skills-manifest.json', 'utf8'));
const report = { startedAt: new Date().toISOString(), appVersion: packageInfo.version, skillVersion: skill.version, simulatedProviders: true, paidCalls: 0, sourceHashes: {}, checks: [], passed: false };
for (const directory of ['desktop', 'server', 'src', 'tests']) {
  for (const entry of await fs.readdir(directory, { recursive: true, withFileTypes: true })) if (entry.isFile() && /\.(cjs|mjs|tsx?|css)$/.test(entry.name)) {
    const file = path.join(entry.parentPath, entry.name);
    report.sourceHashes[path.relative('.', file)] = crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  }
}
const steps = [
  ['pinned-runtime', process.execPath, ['scripts/verify-skill-runtime.mjs']],
  ['agent-regressions', process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--exclude', '**/build-cache/**', '--exclude', '**/release/**', '--exclude', '**/resources/**', 'tests/agentOperations.test.mjs', 'tests/agentFoundation.test.mjs', 'tests/agentWorkflow.test.mjs', 'tests/skillRunner.test.mjs', '--reporter=dot']],
];
for (const [name, command, args] of steps) {
  const start = Date.now(), log = path.join(output, name + '.log'), handle = await fs.open(log, 'w');
  const code = await new Promise(resolve => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', handle.fd, handle.fd] });
    child.on('error', () => resolve(-1)); child.on('close', code => resolve(code));
  }); await handle.close();
  report.checks.push({ name, passed: code === 0, exitCode: code, durationMs: Date.now() - start, log });
  console.log(`${name}: ${code === 0 ? 'PASS' : 'FAIL'} (${Date.now() - start} ms)`);
  if (code !== 0) break;
}
report.passed = report.checks.length === steps.length && report.checks.every(check => check.passed);
report.finishedAt = new Date().toISOString();
await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
console.log('Report: ' + path.join(output, 'report.json')); process.exitCode = report.passed ? 0 : 1;
