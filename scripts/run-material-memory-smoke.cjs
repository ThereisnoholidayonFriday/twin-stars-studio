const path = require('node:path');
const { runElectronSmoke } = require('./lib/electron-smoke-runner.cjs');
require('node:child_process').execFileSync(process.execPath, ['--check', path.join(__dirname, 'material-memory-smoke.cjs')], { windowsHide: true });
runElectronSmoke({ entry: path.join(__dirname, 'material-memory-smoke.cjs'), outputRoot: path.join(__dirname, '../build-cache/material-memory-smoke') })
  .then(report => { console.log(JSON.stringify(report, null, 2)); process.exitCode = report.passed ? 0 : 1; });
