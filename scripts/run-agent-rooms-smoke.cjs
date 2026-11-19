const path = require('node:path');
const { runElectronSmoke } = require('./lib/electron-smoke-runner.cjs');
runElectronSmoke({
  entry: path.join(__dirname, 'agent-rooms-smoke.cjs'),
  outputRoot: path.join(__dirname, '../build-cache/agent-rooms-smoke'),
}).then(report => {
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}).catch(error => { console.error(error); process.exitCode = 1; });
