import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const { runElectronSmoke } = createRequire(import.meta.url)('../scripts/lib/electron-smoke-runner.cjs');
const directories = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true });
});

async function fixture(code, extra = {}) {
  const outputRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'electron-smoke-runner-test-'));
  directories.push(outputRoot);
  const entry = path.join(outputRoot, 'child.cjs');
  await fs.writeFile(entry, code);
  await fs.writeFile(path.join(outputRoot, 'report.json'), JSON.stringify({ runId: 'old', passed: true }));
  const options = {
    entry, outputRoot, checkHost: () => {},
    spawnProcess: (_exe, _args, options) => spawn(process.execPath, [entry], options),
    ...extra,
  };
  return { options, readReport: async () => JSON.parse(await fs.readFile(path.join(outputRoot, 'report.json'), 'utf8')) };
}

const writeResult = `const fs=require('node:fs');const path=require('node:path');fs.writeFileSync(path.join(process.env.TWIN_SMOKE_OUTPUT,'result.json'),JSON.stringify({runId:process.env.TWIN_SMOKE_RUN_ID,passed:true,cases:['synthetic child'],modelCalls:0}));`;

it('refuses an incompatible host before spawning and replaces the previous passed report', async () => {
  let spawned = false;
  const test = await fixture('', {
    checkHost: () => { throw Error('restricted Windows token'); },
    spawnProcess: () => { spawned = true; throw Error('must not launch'); },
  });
  const report = await runElectronSmoke(test.options);
  expect(spawned).toBe(false);
  expect(report).toMatchObject({ passed: false, status: 'failed', error: 'restricted Windows token' });
  expect(await test.readReport()).toEqual(report);
  expect(report.runId).not.toBe('old');
});

it('rejects a stale result even when the child exits successfully', async () => {
  const test = await fixture(writeResult.replace('runId:process.env.TWIN_SMOKE_RUN_ID', 'runId:"old"'));
  expect(await runElectronSmoke(test.options)).toMatchObject({ passed: false, exitCode: 0, error: expect.stringContaining('matching') });
});

it('rejects a successful report if its process subsequently fails', async () => {
  const test = await fixture(writeResult + 'process.exit(7);');
  expect(await runElectronSmoke(test.options)).toMatchObject({ passed: false, exitCode: 7 });
});

it('rejects a zero exit code without a fresh child result', async () => {
  const test = await fixture('process.exit(0);');
  const report = await runElectronSmoke(test.options);
  expect(report).toMatchObject({ passed: false, exitCode: 0 });
  expect(await test.readReport()).toEqual(report);
});

it('records process launch failure instead of leaving stale success', async () => {
  const test = await fixture('', { spawnProcess: () => spawn(path.join(os.tmpdir(), 'nonexistent-electron-smoke-test.exe'), [], { windowsHide: true }) });
  expect(await runElectronSmoke(test.options)).toMatchObject({ passed: false, error: expect.stringContaining('ENOENT') });
});

it('stops a hung child and never accepts its unfinished run', async () => {
  const test = await fixture('setInterval(()=>{},1000);', { timeoutMs: 1000 });
  expect(await runElectronSmoke(test.options)).toMatchObject({ passed: false, error: expect.stringContaining('timed out') });
});

it('accepts only a matching result with a clean process exit and records this run logs', async () => {
  const test = await fixture(writeResult + 'console.log("fresh run");');
  const report = await runElectronSmoke(test.options);
  expect(report).toMatchObject({ passed: true, status: 'passed', exitCode: 0, cases: ['synthetic child'] });
  expect(await test.readReport()).toEqual(report);
  expect(await fs.readFile(path.join(report.runDirectory, 'stdout.log'), 'utf8')).toContain('fresh run');
});
