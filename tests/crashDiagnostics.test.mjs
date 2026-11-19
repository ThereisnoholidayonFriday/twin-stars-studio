import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createCrashDiagnostics } from '../desktop/crash-diagnostics.cjs';
const fixtures = [];
afterEach(async () => { for (const h of fixtures.splice(0)) { h.diagnostics.close(); await fs.rm(h.profile, { recursive: true, force: true }); } });
async function setup(options = {}) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-crash-diagnostics-'));
  const host = Object.assign(new EventEmitter(), { pid: 123, memoryUsage: () => ({ rss: 10, heapUsed: 3, heapTotal: 5, external: 1 }) });
  const app = new EventEmitter();
  const h = { profile, host, app, diagnostics: createCrashDiagnostics({ profile, process: host, app, version: '0.1.68', ...options }) };
  fixtures.push(h); return h;
}
const log = h => fs.readFile(path.join(h.profile, 'diagnostics/lifecycle.ndjson'), 'utf8');
it('records fatal and renderer causes without swallowing exceptions or recording private payloads', async () => {
  const h = await setup();
  h.host.emit('uncaughtExceptionMonitor', Object.assign(new Error('secret prompt and key'), { code: 'ERR_TEST' }), 'uncaughtException');
  h.diagnostics.record('renderer-process-gone', { reason: 'oom', exitCode: -1, message: 'secret prompt and key', url: 'https://private' });
  const rows = await log(h);
  expect(rows).toContain('fatal-exception'); expect(rows).toContain('oom'); expect(rows).toContain('ERR_TEST');
  expect(rows).not.toContain('secret'); expect(rows).not.toContain('https://');
  expect(h.host.listenerCount('uncaughtException')).toBe(0); expect(h.host.listenerCount('unhandledRejection')).toBe(0);
});
it('distinguishes an incomplete prior session from a normally exited session', async () => {
  const h = await setup(); h.diagnostics.close();
  h.diagnostics = createCrashDiagnostics({ profile: h.profile, process: h.host, app: h.app, version: '0.1.68' });
  expect((await log(h)).match(/previous-session-incomplete/g)).toHaveLength(1);
  h.app.emit('before-quit'); h.host.emit('exit', 0); h.diagnostics.close();
  h.diagnostics = createCrashDiagnostics({ profile: h.profile, process: h.host, app: h.app, version: '0.1.68' });
  expect((await log(h)).match(/previous-session-incomplete/g)).toHaveLength(1);
});
it('bounds logs and tolerates an unwritable diagnostics path', async () => {
  const h = await setup({ maxBytes: 700 });
  for (let i = 0; i < 50; i++) h.diagnostics.record('memory-sample');
  for (const name of ['lifecycle.ndjson', 'lifecycle.ndjson.previous']) expect((await fs.stat(path.join(h.profile, 'diagnostics', name))).size).toBeLessThan(1500);
  h.diagnostics.close();
  await fs.rm(path.join(h.profile, 'diagnostics'), { recursive: true });
  await fs.writeFile(path.join(h.profile, 'diagnostics'), 'not a directory');
  expect(() => { h.diagnostics = createCrashDiagnostics({ profile: h.profile, process: h.host, app: h.app, version: '0.1.68' }); h.diagnostics.record('ready'); }).not.toThrow();
});
it('records renderer usage in bytes and excludes process names and command lines', async () => {
  const h = await setup();
  h.app.getAppMetrics = () => [{ pid: 456, type: 'Tab', name: 'private project', commandLine: 'secret', memory: { workingSetSize: 1024, peakWorkingSetSize: 2048, privateBytes: 512 } }];
  h.diagnostics.record('memory-sample');
  const rows = (await log(h)).trim().split('\n').map(JSON.parse);
  expect(rows.at(-1).memory.processes).toEqual([{ pid: 456, type: 'Tab', workingSetSize: 1048576, peakWorkingSetSize: 2097152, privateBytes: 524288 }]);
  expect(await log(h)).not.toMatch(/private project|commandLine|secret/);
  h.app.getAppMetrics = () => { throw Error('not ready'); };
  expect(() => h.diagnostics.record('renderer-process-gone', { reason: 'oom' })).not.toThrow();
});
