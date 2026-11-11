// Isolated hidden Electron + real utilityProcess. Every model response is local;
// the transport asserts chat-only and never reaches a network provider.
const { app, utilityProcess } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { atomic, hash, read } = require('../desktop/service-storage.cjs');
const { buildMaterialCache, fragmentSignatures } = require('../desktop/material-cache.cjs');
const { PARSER_VERSION } = require('../desktop/material-service.cjs');
const output = path.resolve('build-cache/workflow-optimization-smoke', String(Date.now()));
const profile = path.join(output, 'profile'); app.setPath('userData', profile); app.disableHardwareAcceleration();
let services, folders, child; const calls = [];
const timeout = setTimeout(() => { console.error('optimization smoke timed out'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  const source = path.join(output, 'source'); await fs.mkdir(source, { recursive: true });
  await fs.writeFile(path.join(source, 'fixture.txt'), '合成事实：保持蓝色方块。');
  folders = require('../desktop/folder-reader.cjs').createFolderReader(profile);
  const first = await folders.grant(source, 'p1'), second = await folders.grant(source, 'p2');
  const module = require('../desktop/studio-models.cjs'), original = module.createStudioModels;
  module.createStudioModels = (credentials, _transport, ledger, guard) => original(credentials, async input => {
    assert.equal(input.action, 'chat'); const message = input.messages.at(-1), prompt = message.content;
    calls.push({ imageCount: message.images?.length || 0, batch: prompt.startsWith('资料逐图事实读取') });
    const text = prompt.startsWith('资料逐图事实读取') ? JSON.stringify({ observations: message.images.map((_, index) => ({ id: `IMAGE-${index + 1}`, observation: '实际合成图是蓝色方块。' })) })
      : prompt.includes('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document', brief_defaults: { product_name: '合成方块' } }) : '保持蓝色方块；仅用于软件测试。';
    return { ok: true, text, usage: { input_tokens: 10, output_tokens: 10 } };
  }, ledger, guard);
  services = require('../desktop/studio-services.cjs').createStudioServices({ profile, folders, credentials: { list: async () => [] }, web: { tool: async () => { throw Error('Network forbidden in smoke'); } }, notify: () => {},
    runnerFactory: options => require('../desktop/agent-process.cjs').createAgentProcess({ ...options, spawn: () => (child = utilityProcess.fork(path.resolve('desktop/agent-worker.cjs'), [], { serviceName: 'Workflow optimization verification', stdio: 'ignore' })) }),
  });
  const state = await services.materials.prepare(first.id), file = state.files[0];
  const png = await require('sharp')({ create: { width: 16, height: 16, channels: 3, background: '#6497aa' } }).png().toBuffer();
  const cache = buildMaterialCache({ content: '合成事实：保持蓝色方块。', images: Array.from({ length: 6 }, (_, index) => ({ name: 'synthetic-' + index, source: 'data:image/png;base64,' + png.toString('base64') })), warnings: [] }, file);
  Object.assign(file, { fragments: 7, images: 6, characters: cache.fragments[0].text.length, cacheSha256: hash(cache), fragmentSignatures: fragmentSignatures(cache) });
  await atomic(path.join(profile, 'material-tasks', first.id, file.version + '.json'), cache);
  await atomic(path.join(profile, 'material-tasks', first.id, 'manifest.json'), state);
  await atomic(path.join(profile, 'material-cache-v2', 'parsed', hash([PARSER_VERSION, file.sha256, file.relativePath]) + '.json'), { version: PARSER_VERSION, sha256: file.sha256, digest: hash(cache), cache });
  const model = { id: 'mock', modelId: 'synthetic', baseUrl: 'https://example.invalid', protocol: 'openai', concurrency: 2, capabilities: ['text', 'vision'] };
  const run = await services.runner.start({ coordinator: true, project: { id: 'p1', linkedFolders: [first], documents: [], assets: [] }, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id }, prompt: '读取测试资料，随后等待选项确认' });
  await services.runner.whenIdle(run.id); const result = await services.runner.get(run.id);
  assert.equal(result.waiting?.kind, 'options', result.error); assert.notEqual(child.pid, process.pid);
  assert.equal(result.coverage[0].analyzed, 7); assert.equal(calls.filter(row => row.batch).length, 2);
  const job = await read(path.join(services.runner.root(run.id), 'studio-job.json')); assert.equal(job.input, undefined); assert(job.inputRef);
  const before = calls.length;
  const chat = await services.call('chat', { id: 'cross-project', model, models: [model], folders: [second], settings: { webMode: 'off' }, prompt: '概括资料事实' });
  assert.equal(chat.complete, true); assert.equal(chat.observations.length, 7); assert(chat.observations.every(row => row.folderId === second.id));
  assert.equal(calls.length, before + 1, 'Only the new question may call the model; all source facts must be reused');
  await atomic(path.join(output, 'report.json'), { passed: true, utilityProcess: true, fragments: 7, imageBatches: 2, crossProjectSourceCalls: 0, calls, paidCalls: 0, installedProfileTouched: false });
  console.log(JSON.stringify({ passed: true, report: path.join(output, 'report.json') }));
}).then(async () => { await services?.close(); await folders?.close(); clearTimeout(timeout); app.exit(0); }).catch(async error => { console.error(error.stack); await services?.close().catch(() => {}); await folders?.close().catch(() => {}); clearTimeout(timeout); app.exit(1); });
