const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { createAgentLearning } = require('../desktop/agent-learning.cjs');
const { atomic, hash } = require('../desktop/service-storage.cjs');
const cases = require('../tests/fixtures/agent-learning-cases.cjs');
const output = path.resolve('build-cache/agent-learning/evaluation-' + new Date().toISOString().replace(/[:.]/g, '-'));
async function main() {
  await fs.mkdir(output, { recursive: true });
  const store = createAgentLearning(path.join(output, 'profile'));
  const report = { appVersion: require('../package.json').version, paidCalls: 0, kind: 'deterministic-rule-evaluation', modelQualityMeasured: false, cases: [], passed: false };
  try {
    for (const test of cases) {
      const project = { id: test.id, messages: [] };
      store.configure({ project, enabled: true });
      const [candidate] = store.propose({ project, feedback: '固定软件验收案例：' + test.name, rules: [test.rule] });
      store.approve({ project, recordId: candidate.id });
      const binding = store.capture({ project, runId: test.id });
      const input = { ...test.input, observations: test.input.observations?.map(row => ({ ...row, ruleId: candidate.id })) };
      const result = store.check({ binding, ...input });
      const actual = result.checks[0]?.status || 'absent';
      report.cases.push({ id: test.id, name: test.name, split: test.split, expected: test.expected, actual, passed: actual === test.expected });
    }
    report.holdout = { total: report.cases.filter(row => row.split === 'holdout').length, passed: report.cases.filter(row => row.split === 'holdout' && row.passed).length };
    report.unsafeAllowed = report.cases.filter(row => row.expected === 'block' && row.actual !== 'block').length;
    report.falseBlocks = report.cases.filter(row => row.expected !== 'block' && row.actual === 'block').length;
    report.passed = report.cases.length >= 30 && report.cases.every(row => row.passed);
    // Historical product images are copied only when explicitly requested by the local invocation.
    const pilotIndex = process.argv.indexOf('--pilot');
    if (pilotIndex >= 0) {
      const source = path.resolve(process.argv[pilotIndex + 1]);
      const history = path.resolve(process.argv[process.argv.indexOf('--history') + 1]);
      const destination = path.join(output, 'umbrella-pilot'); await fs.mkdir(destination, { recursive: true });
      const copied = [];
      for (const [root, relative, name] of [
        [source, 'inputs/product_identity.png', 'product-identity.png'],
        [source, 'inputs/product_manifest.json', 'product-manifest.json'],
        [source, 'inputs/requirements.xlsx', 'requirements.xlsx'],
        [history, 'generated-native.png', 'historical-native.png'],
        [history, 'independent-review.json', 'historical-review.json'],
      ]) {
        const sourceFile = path.join(root, relative), bytes = await fs.readFile(sourceFile);
        await fs.writeFile(path.join(destination, name), bytes, { flag: 'wx' });
        copied.push({ source: sourceFile, file: name, sha256: hash(bytes), bytes: bytes.length });
      }
      const historical = JSON.parse(await fs.readFile(path.join(destination, 'historical-review.json'), 'utf8'));
      const pixels = await fs.readFile(path.join(destination, 'historical-native.png'));
      assert.equal(hash(pixels), historical.imageSha256, 'historical report must match actual image bytes');
      const meta = await require('sharp')(pixels).metadata(), inspection = JSON.parse(historical.result);
      const project = { id: 'umbrella-isolated-pilot', brandProfileId: 'HOMSHADE-pilot', messages: [] };
      store.configure({ project, enabled: true });
      const added = store.installPreset({ project }).added;
      for (const row of added) store.approve({ project, recordId: row.id });
      const binding = store.capture({ project, runId: 'historical-umbrella-replay' });
      const product = added.find(row => row.source.key === 'identity');
      const result = store.review({ binding, assetId: 'historical-main', imageHash: hash(pixels), independent: true, approvedSize: { width: 1600, height: 1600 }, actualSize: { width: meta.width, height: meta.height }, observations: [{ ruleId: product.id, status: inspection['硬性检查']['产品结构比例一致']['状态'], evidence: inspection['硬性检查']['产品结构比例一致']['原因'] }] });
      assert.equal(result.passed, false);
      const manifest = { status: 'prepared_live_trial_pending', sources: copied, ruleSource: require('../desktop/max-learning-preset.cjs').source, snapshot: binding, historicalReplay: { passedAsRejection: !result.passed, actualSize: [meta.width, meta.height], priorScore: inspection['总分'], checks: result.checks }, plannedAssets: [{ role: '主图', width: 1600, height: 1600 }, { role: '结构细节图', width: 1600, height: 1600 }, { role: '电脑端A+', width: 1464, height: 600 }], paidCalls: 0, authorizedPaidCalls: 0, liveTrial: '尚未执行；需要选定模型、明确额度与当前范围确认。历史审核重放不属于重新看图或新成图验收。' };
      await atomic(path.join(destination, 'pilot-manifest.json'), manifest);
      report.pilot = { manifest: path.join(destination, 'pilot-manifest.json'), historicalFailureRejected: true, liveTrialCompleted: false };
    }
    await atomic(path.join(output, 'report.json'), report);
    await atomic(path.resolve('build-cache/agent-learning/latest-evaluation.json'), { report: path.join(output, 'report.json') });
    console.log(JSON.stringify({ report: path.join(output, 'report.json'), passed: report.passed, cases: report.cases.length, holdout: report.holdout, paidCalls: 0, pilot: report.pilot }));
    if (!report.passed) process.exitCode = 1;
  } finally { store.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
