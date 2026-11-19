const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
async function verifyRuntime(output, profile) {
  const sharp = require('sharp');
  const { officePreview } = require('./material-formats.cjs');
  const { createGlmOcr, ENDPOINT } = require('./glm-ocr.cjs');
  const resources = require('./resource-path.cjs')();
  await fs.mkdir(output, { recursive: true });
  const checks = [];
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Rendering OCR fixture');
  const png = await sharp(Buffer.from('<svg width="600" height="160"><rect width="600" height="160" fill="white"/><text x="30" y="100" font-size="60">READ 12345</text></svg>')).png().toBuffer();
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Loading OCR');
  const ocr = createGlmOcr({ getKey: () => 'runtime-fixture-key', fetch: async (url, options) => {
    assert.equal(url, ENDPOINT); const body = JSON.parse(options.body);
    assert.equal(body.model, 'glm-ocr'); assert.match(body.file, /^data:image\/png;base64,/);
    await sharp(Buffer.from(body.file.split(',')[1], 'base64')).metadata();
    return new Response(JSON.stringify({ md_results: 'READ 12345' }));
  } });
  const recognized = await ocr(png); assert.match(recognized.text, /12345/); checks.push('packaged GLM OCR adapter handles real image encoding and mocked API response (offline; no remote recognition verified)');
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Loading Office/PDF');
  const document = await officePreview(Buffer.from('{\\rtf1\\ansi Local document FACT 87654}'), 'fixture.rtf', { ocrEnabled: false });
  assert.equal(document.images.length, 1); assert.match(document.content, /87654/); checks.push('bundled Office converter and PDF.js render real page');
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Loading pinned Python/skills');
  const { createMaxController } = require('./max-controller.cjs'), controller = createMaxController(profile);
  const runId = 'runtime-verification-' + Date.now();
  await controller.command(runId, 'init', undefined, { projectId: 'runtime-test' });
  const state = await controller.snapshot(runId);
  assert.equal(state.controls.policy.workflow_profile, 'streamlined'); assert.equal(state.controls.policy.commercial_workflow.version, 1);
  await assert.rejects(controller.command(runId, 'reserve-attempt', undefined, { asset: 'unauthorized', producerId: 'test' })); checks.push('bundled Python executes pinned Max and rejects unauthorized generation');
  const registry = require('./skill-registry.cjs').createSkillRegistry(profile), list = await registry.list();
  const content = await registry.content(list[0]); assert.equal(content.missing.length, 0); checks.push('complete bundled skill dependency graph');
  // Loading actual packaged native modules catches ASAR/native ABI mistakes.
  require('ag-psd'); await import('@modelcontextprotocol/sdk/client/index.js'); checks.push('PSD parser and real MCP client load');
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Checking local task MCP bridge');
  const remote = require('./remote-task-bridge.cjs').createRemoteTaskBridge({ get: async () => ({ id: 'runtime-task', status: 'paused' }) });
  const connectors = require('./connector-service.cjs').createConnectorService();
  try {
    const connection = await remote.start({ runIds: ['runtime-task'], dmPolicy: 'allowlist', allowedUsers: 'offline-sandbox' });
    const connector = { id: 'runtime-connector', type: 'MCP', endpoint: connection.url };
    const discovered = await connectors.connect({ connector, token: connection.token });
    assert.equal(discovered.tools.length, 2);
    const response = await connectors.execute({ connector, tool: 'studio_task_status', arguments: { runId: 'runtime-task' }, confirmed: true });
    assert.equal(JSON.parse(response.content[0].text).status, 'paused');
    checks.push('packaged MCP connector discovers and queries authorized local tasks');
  } finally { await connectors.close(); await remote.close(); }
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Running offline semantic encoder');
  const semantic = require('./semantic-encoder.cjs');
  try {
    const vectors = await semantic.encode(['本机离线语义搜索验收']);
    assert.equal(vectors.length, 1); assert.equal(vectors[0].length, semantic.dimensions);
    assert(vectors[0].every(Number.isFinite)); checks.push('Windows x64 offline semantic model produces a real embedding');
  } finally { await semantic.close(); }
  await fs.writeFile(path.join(output, 'runtime-progress.txt'), 'Loading isolated Agent process');
  const agent = require('./agent-process.cjs').createAgentProcess({ profile, notify: () => {} });
  try {
    const recovered = await agent.recover();
    assert.equal(recovered.issues.length, 0);
    assert.equal(agent.health().state, 'running');
    assert.notEqual(agent.health().pid, process.pid);
    checks.push('packaged Agent utility process starts and recovers through real RPC');
  } finally { await agent.close(); }
  const report = { ok: true, resources, checks, ocr: recognized.text, officeText: document.content, completedAt: new Date().toISOString() };
  await fs.writeFile(path.join(output, 'runtime-report.json'), JSON.stringify(report, null, 2)); return report;
}
module.exports = { verifyRuntime };
