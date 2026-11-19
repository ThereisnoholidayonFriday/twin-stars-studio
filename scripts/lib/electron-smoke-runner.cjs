const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile, execFileSync } = require('node:child_process');

function assertElectronTestHost() {
  if (process.platform !== 'win32') return;
  const probe = fs.readFileSync(path.join(__dirname, 'check-electron-test-host.ps1'), 'utf8');
  const result = JSON.parse(execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command', probe,
  ], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).replace(/^\uFEFF/, ''));
  if (result.restricted !== false) {
    throw new Error('Electron UI 测试不能从 Windows 受限令牌进程启动：嵌套沙箱会在初始化时触发原生崩溃。请从普通 Windows 终端运行；自动化工具需使用获准的沙箱外执行。不要关闭 Electron 沙箱或扩大目录权限。');
  }
}

// The parent owns the final verdict: a child report alone is not proof of success.
async function runElectronSmoke({ entry, outputRoot, timeoutMs = 120000, checkHost = assertElectronTestHost, spawnProcess = spawn }) {
  const runId = crypto.randomUUID();
  const runDirectory = path.join(path.resolve(outputRoot), 'runs', runId);
  fs.mkdirSync(runDirectory, { recursive: true });
  const reportPath = path.join(path.resolve(outputRoot), 'report.json');
  const report = { runId, startedAt: new Date().toISOString(), runDirectory, passed: false, status: 'starting' };
  const save = () => {
    fs.writeFileSync(path.join(runDirectory, 'report.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  };
  save(); // Invalidate previous success before preflight or spawning Electron.
  let stdout, stderr;
  try {
    checkHost();
    stdout = fs.openSync(path.join(runDirectory, 'stdout.log'), 'w');
    stderr = fs.openSync(path.join(runDirectory, 'stderr.log'), 'w');
    const outcome = await new Promise((resolve, reject) => {
      const env = { ...process.env, TWIN_SMOKE_RUN_ID: runId, TWIN_SMOKE_OUTPUT: runDirectory };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawnProcess(require('electron'), [
        '--enable-logging=file', '--log-file=' + path.join(runDirectory, 'chromium.log'), path.resolve(entry),
      ], { cwd: path.resolve(__dirname, '../..'), env, windowsHide: true, shell: false, stdio: ['ignore', stdout, stderr] });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        // Only terminate the test process tree created by this invocation.
        if (process.platform === 'win32' && child.pid) {
          execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
            if (error) child.kill();
          });
        } else child.kill('SIGKILL');
      }, timeoutMs);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut }); });
    });
    report.exitCode = outcome.code;
    report.signal = outcome.signal;
    if (outcome.timedOut) throw new Error('Electron UI test timed out; its process tree was stopped.');
    if (outcome.code !== 0) throw new Error(`Electron exited unsuccessfully (code=${outcome.code}, signal=${outcome.signal}). See this run's stderr.log and chromium.log.`);
    const childReport = JSON.parse(fs.readFileSync(path.join(runDirectory, 'result.json'), 'utf8'));
    if (childReport.runId !== runId || childReport.passed !== true) throw new Error('Missing matching successful result for this invocation.');
    report.passed = true;
    report.status = 'passed';
    report.cases = childReport.cases;
    report.modelCalls = childReport.modelCalls;
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
  } finally {
    if (stdout !== undefined) fs.closeSync(stdout);
    if (stderr !== undefined) fs.closeSync(stderr);
    report.finishedAt = new Date().toISOString();
    save();
  }
  return report;
}

module.exports = { assertElectronTestHost, runElectronSmoke };
