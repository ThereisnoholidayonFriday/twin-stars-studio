const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

// Local, bounded lifecycle records. Never store prompts, credentials, URLs,
// exception messages or stacks here. Native dumps are separately local-only.
function createCrashDiagnostics({ profile, version, process: host = process, app, maxBytes = 1024 * 1024 }) {
  const directory = path.join(profile, 'diagnostics');
  const log = path.join(directory, 'lifecycle.ndjson');
  const stateFile = path.join(directory, 'last-session.json');
  const token = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(value) ? value : undefined;
  const session = { id: crypto.randomUUID(), pid: host.pid, version, startedAt: new Date().toISOString(), phase: 'started' };
  let previous;
  try { fs.mkdirSync(directory, { recursive: true }); previous = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  function memory() {
    const value = host.memoryUsage();
    const sample = { rss: value.rss, heapUsed: value.heapUsed, heapTotal: value.heapTotal, external: value.external, freeSystem: os.freemem(), totalSystem: os.totalmem() };
    // Electron metrics are in KiB. Record only numeric usage and process types;
    // names, command lines, URLs and workspace contents never enter this log.
    try { sample.processes = app?.getAppMetrics?.().slice(0, 32).map(row => ({
      pid: row.pid, type: token(row.type),
      ...Object.fromEntries(['workingSetSize', 'peakWorkingSetSize', 'privateBytes'].filter(key => Number.isFinite(row.memory?.[key])).map(key => [key, row.memory[key] * 1024])),
    })); } catch { /* Metrics may be unavailable before ready or after a crash. */ }
    return sample;
  }
  function record(event, fields = {}) {
    try {
      const details = {};
      for (const key of ['reason', 'type', 'name', 'code', 'origin']) if (token(fields[key])) details[key] = fields[key];
      if (Number.isFinite(fields.exitCode)) details.exitCode = fields.exitCode;
      const row = { at: new Date().toISOString(), sessionId: session.id, event, ...details, memory: memory() };
      if (fs.existsSync(log) && fs.statSync(log).size >= maxBytes) {
        fs.rmSync(log + '.previous', { force: true }); fs.renameSync(log, log + '.previous');
      }
      fs.appendFileSync(log, JSON.stringify(row) + '\n');
      if (event !== 'memory-sample') {
        fs.writeFileSync(stateFile + '.tmp', JSON.stringify({ ...session, lastEvent: event, updatedAt: row.at }));
        fs.renameSync(stateFile + '.tmp', stateFile);
      }
    } catch { /* Failure to write diagnostics must not terminate the app. */ }
  }
  if (previous && previous.phase !== 'exited') record('previous-session-incomplete');
  record('start');
  const fatal = (error, origin) => record('fatal-exception', { name: error?.name, code: error?.code, origin });
  const exiting = exitCode => { session.phase = 'exited'; record('process-exit', { exitCode }); };
  const quitting = () => { session.phase = 'exiting'; record('quit-requested'); };
  const ready = () => { session.phase = 'ready'; record('ready'); };
  const gone = (_event, details) => record('child-process-gone', details);
  // Monitor preserves Node's fatal behavior; it does not swallow exceptions or
  // install an unhandledRejection handler that lets a corrupt process continue.
  host.on('uncaughtExceptionMonitor', fatal);
  host.on('exit', exiting);
  app?.on('before-quit', quitting);
  app?.on('ready', ready);
  app?.on('child-process-gone', gone);
  const timer = setInterval(() => record('memory-sample'), 30000); timer.unref?.();
  return { record, close() {
    clearInterval(timer); host.removeListener('uncaughtExceptionMonitor', fatal); host.removeListener('exit', exiting);
    app?.removeListener('before-quit', quitting); app?.removeListener('ready', ready); app?.removeListener('child-process-gone', gone);
  } };
}
module.exports = { createCrashDiagnostics };
