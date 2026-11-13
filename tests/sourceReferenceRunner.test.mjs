import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { fixture } from './maxFixture.mjs';

const directories = [], runners = [];
afterEach(async () => {
  for (const runner of runners.splice(0)) await runner.shutdown();
  for (const directory of directories.splice(0)) {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== path.resolve(os.tmpdir()) || !path.basename(resolved).startsWith('source-reference-runner-')) throw Error('Unexpected cleanup path');
    await fs.rm(resolved, { recursive: true, force: true });
  }
});

it.each(['limit', 'lost-reply'])('persists reference recovery through real runner restart (%s)', async mode => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'source-reference-runner-')); directories.push(profile);
  const controller = createMaxController(profile), runId = 'source-references';
  const { choices, png } = await fixture(controller, runId);
  let pages = 0, repairs = 0;
  const models = { summarize: async () => '资料已读', text: async (_model, prompt, ...args) => {
    if (prompt.startsWith('仅根据资料读取等级')) return JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' });
    if (prompt.startsWith('仅修复指定要求')) {
      repairs++;
      if (mode === 'limit') return '{"source_patches":[]}';
      const items = JSON.parse(prompt.split('待修复条目JSON:')[1].split('\n修复条目结束。')[0]);
      const text = JSON.stringify({ source_patches: items.map(item => { const entry = item.allowedSources[0], start = entry.text.indexOf('近圆'); return { role: 'requirements', id: item.id, source_id: entry.source_id, start, end: start + 2 }; }) });
      const requestId = args.at(-1).callId;
      await fs.mkdir(path.join(controller.root(runId), 'text-results'), { recursive: true });
      await fs.writeFile(path.join(controller.root(runId), 'text-results', requestId + '.json'), JSON.stringify({ requestId, complete: true, text }));
      throw Object.assign(new Error('Lost completed reference response'), { category: 'provider_timeout', httpStatus: 524 });
    }
    if (!prompt.includes('必须返回仅含')) return '产品观察';
    pages++;
    const records = JSON.parse(prompt.split('本包来源记录JSON:')[1].split('\n来源记录结束。')[0]), file = records.find(row => row.kind === 'original_text');
    const sourcePath = prompt.match(/source.path 写 (inputs\/evidence\/[^，]+)，/)[1];
    return JSON.stringify({ product_master: { facts: [], invariants: ['保持蓝色结构'], evidence_views: records.flatMap(row => row.image ? [row.image] : row.images || []) },
      requirements: { requirements: [{ requirement_id: 'R-user', origin: 'user_request', status: 'proposed', text: '按用户回答选择伞型', source: { path: sourcePath, locator: file.id, quote: file.text } }] },
      copy_master: { entries: [] }, _page: { complete: true, next: '' }, _coverage: records.map(row => ({ source_id: row.id, record_ids: [], reason: '已读取' })) });
  } };
  const options = { profile, controller, models, registry: { content: async () => ({}) }, materials: {} };
  const create = () => { const runner = createSkillRunner(options); runners.push(runner); return runner; };
  let runner = create();
  const model = { id: 'model', modelId: 'model', baseUrl: 'https://example.invalid', protocol: 'openai', capabilities: ['text', 'vision', 'edit', 'image'] };
  await runner.start({ coordinator: true, project: { id: 'test-project', skillRunId: runId, assets: [{ id: 'blue', name: 'Product', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [{ id: 'doc', name: '需求.txt', content: '产品规格来源，保持128×128尺寸。' }] }, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id, imageModelId: model.id }, prompt: '用户回答：近圆' });
  await runner.whenIdle(runId);
  let state = await runner.get(runId);
  await runner.control(runId, 'step-mode', { mode: 'manual' });
  await runner.confirm(runId, { ...state.waiting, choices, publicQuery: '产品' }); await runner.whenIdle(runId);
  state = await runner.get(runId);
  await runner.confirm(runId, { ...state.waiting }); await runner.whenIdle(runId);
  state = await runner.get(runId);
  expect(state.status).toBe('blocked'); expect(pages).toBe(1);
  expect(repairs).toBe(mode === 'limit' ? 2 : 1);
  const checkpointDir = path.join(controller.root(runId), 'checkpoints');
  const pageFile = (await fs.readdir(checkpointDir)).find(name => name.startsWith('source-controls-'));
  const checkpoint = JSON.parse(await fs.readFile(path.join(checkpointDir, pageFile), 'utf8'));
  expect(checkpoint.pendingSourcePage.responseHash).toBeTruthy();
  expect(checkpoint.pendingSourcePage.recovery.attempts).toBe(repairs);
  await runner.shutdown();
  // A changed recovery epoch must not invalidate a completed repair receipt.
  const jobFile = path.join(controller.root(runId), 'studio-job.json'), job = JSON.parse(await fs.readFile(jobFile, 'utf8'));
  job.structuredRecovery = 'later-recovery-epoch'; await fs.writeFile(jobFile, JSON.stringify(job));
  runner = create(); await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(pages).toBe(1); expect(repairs).toBe(mode === 'limit' ? 2 : 1);
  if (mode === 'limit') {
    expect(state.failure.code).toBe('SOURCE_REFERENCE_REPAIR_LIMIT');
    await runner.resume(runId); await runner.whenIdle(runId); expect(repairs).toBe(2); expect(pages).toBe(1);
  } else {
    expect(state.waiting?.stage, state.error).toBe('requirements');
    const audit = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'inputs/source-control-coverage.json'), 'utf8'));
    expect(audit.sourceRecoveries[0]).toMatchObject({ attempts: 1, semanticValidation: 'not_performed' });
    expect(audit.sourceRecoveries[0].patches).toHaveLength(1);
  }
  const guard = JSON.parse(await fs.readFile(path.join(checkpointDir, checkpoint.guardId + '.json'), 'utf8'));
  expect(Object.values(guard.sourceRepairs)).toEqual([mode === 'limit' ? 2 : 1]);
  expect(guard.calls).toBe(mode === 'limit' ? 3 : 2);
}, 60000);
