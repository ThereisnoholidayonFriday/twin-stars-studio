import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { atomic } from '../desktop/service-storage.cjs';
import { hash } from '../desktop/service-storage.cjs';
import { fixture } from './maxFixture.mjs';

const sessions = [];
afterEach(async () => {
  for (const { runner, profile } of sessions.splice(0)) {
    await runner.shutdown();
    if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('studio-continuity-')) throw Error('Unsafe cleanup');
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 30000);
async function setup() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-continuity-'));
  const controller = createMaxController(profile), id = 'continuity';
  const { png, controls } = await fixture(controller, id);
  const calls = [];
  const model = { id: 'analysis', modelId: 'synthetic', capabilities: ['text', 'vision'] };
  const input = { id: 'test-project', assets: [{ id: 'product', name: 'product.png', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [], requirements: [] };
  const job = { id, projectId: input.id, status: 'paused', createdAt: new Date().toISOString(), input, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id }, prompt: '开始完整流程', evidence: 'previous evidence', coverage: [], gradeInfo: { document_grades: [] } };
  const models = {
    summarize: async () => '产品资料已读完',
    text: async (_model, prompt) => { calls.push(prompt); return prompt.startsWith('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document', brief_defaults: { questions: [] } }) : '实际产品图观察'; },
  };
  const runner = createSkillRunner({ profile, controller, materials: {}, registry: { content: async () => { throw Error('Must confirm options before authoring'); } }, models });
  sessions.push({ runner, profile });
  return { runner, controller, controls, id, job, input, model, models, calls, save: () => atomic(path.join(controller.root(id), 'studio-job.json'), job) };
}
it('restores a paused confirmation without approving it or calling a model', async () => {
  const h = await setup();
  for (const kind of ['intake', 'options', 'outline', 'direction', 'stage', 'source']) {
    h.job.waiting = { kind, version: 'current-' + kind };
    await h.save();
    const resumed = await h.runner.resume(h.id);
    expect(resumed.status).toBe('waiting');
    expect(resumed.waiting).toEqual(h.job.waiting);
    expect(resumed.workerActive).toBe(false);
  }
  h.job.status = 'cancelled'; await h.save();
  expect((await h.runner.resume(h.id)).status).toBe('cancelled');
  expect(h.calls).toHaveLength(0);
}, 60000);

it('exposes and stops the legacy Office validation loop before any new model request', async () => {
  const h = await setup();
  const relativePath = '图需.xlsx', fileSha256 = 'unchanged-original';
  h.job.status = 'blocked';
  h.job.failure = { kind: 'validation', message: '准确文案与来源原句不一致：COPY-tilt', recovery: 'resume' };
  h.job.coverage = [{ relativePath, fileSha256, version: hash([relativePath, fileSha256, 'studio-materials-3']) }];
  await h.save();
  const before = await fs.readFile(path.join(h.controller.root(h.id), 'studio-job.json'), 'utf8');
  expect((await h.runner.get(h.id)).failure.recovery).toBe('refresh-inputs');
  expect(await fs.readFile(path.join(h.controller.root(h.id), 'studio-job.json'), 'utf8')).toBe(before);
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
    expect(result).toMatchObject({ status: 'blocked', workerActive: false, failure: { code: 'SOURCE_PARSE_OUTDATED', recovery: 'refresh-inputs' } });
  }
  expect(h.calls).toHaveLength(0);
  // Use the existing explicit refresh path; do not approve old controls or
  // modify evidence in place. With no prior options it must return to options.
  await expect(h.runner.refreshInputs(h.id, h.input, [h.model], h.job.settings)).rejects.toMatchObject({code:'SOURCE_REFRESH_PREVIEW_REQUIRED'});
  const preview = await h.runner.previewInputs(h.id, h.input, [h.model], h.job.settings);
  expect(preview.canConfirm).toBe(true);
  await h.runner.refreshInputs(h.id, h.input, [h.model], h.job.settings, preview.version);
  await h.runner.whenIdle(h.id);
  expect(await h.runner.get(h.id)).toMatchObject({ status: 'waiting', waiting: { kind: 'options' }, failure: null });
  expect((await h.runner.get(h.id)).failureChain.some(row=>row.message.includes('COPY-tilt'))).toBe(true);
}, 60000);

it.each(['storage', 'text-request', 'image-request'])('legacy Office recovery preserves the %s protection and makes no new call', async protection => {
  const h = await setup();
  const relativePath = '图需.xlsx', fileSha256 = 'unchanged-original';
  h.job.status = 'blocked';
  h.job.failure = { kind: 'validation', message: '准确文案与来源原句不一致', recovery: 'resume' };
  h.job.coverage = [{ relativePath, fileSha256, version: hash([relativePath, fileSha256, 'studio-materials-3']) }];
  let code;
  if (protection === 'storage') {
    h.job.failure = { kind: 'storage', message: '写入未确认', recovery: 'retry-save' };
    code = 'STORAGE_UNCHECKED';
  } else if (protection === 'image-request') {
    h.job.inFlight = { taskId: 'existing-provider-task', assetId: 'product' };
    code = 'IMAGE_RESULT_UNKNOWN';
  } else {
    await atomic(path.join(h.controller.root(h.id), 'checkpoints', hash('outstanding-request') + '.json'), { requestState: 'unknown', requestId: 'existing-text-request' });
    code = 'TEXT_RESULT_UNKNOWN';
  }
  await h.save();
  const jobPath = path.join(h.controller.root(h.id), 'studio-job.json');
  const before = await fs.readFile(jobPath, 'utf8');
  if (protection === 'storage') expect((await h.runner.get(h.id)).failure.recovery).toBe('retry-save');
  else await expect(h.runner.resume(h.id)).rejects.toMatchObject({ code });
  await expect(h.runner.refreshInputs(h.id, h.input, [h.model], h.job.settings)).rejects.toMatchObject({ code });
  expect(await fs.readFile(jobPath, 'utf8')).toBe(before);
  expect(h.calls).toHaveLength(0);
}, 60000);

it('stops at the explicitly requested research boundary without planning or generating more work', async () => {
  const h = await setup();
  h.job.prompt = '我给你关联了一个文件夹，你先给我测试从启动完整流程到市场与视觉研究步骤能不能跑通';
  h.job.researchDone = true;
  h.job.optionsSource = { type: 'user_message', reference: 'test', quote: '确认选项' };
  await h.controller.command(h.id, 'bind-bundle', Object.fromEntries(['policy', 'product_master', 'requirements', 'copy_master', 'research', 'aesthetics'].map(role => [role, h.controls[role]])));
  await h.save();
  await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  const run = await h.runner.get(h.id);
  expect(run, run.error).toMatchObject({ status: 'waiting', waiting: { kind: 'stage', stage: 'research' } });
  expect(run.label).toContain('指定的测试阶段');
  expect(h.calls).toHaveLength(0);
  expect((await h.controller.snapshot(h.id)).controls.plan).toBeUndefined();
}, 60000);
it('refreshing materials before the first options confirmation returns to options without authoring controls', async () => {
  const h = await setup(); await h.save();
  await h.runner.refreshInputs(h.id, h.input, [h.model], h.job.settings);
  await h.runner.whenIdle(h.id);
  const run = await h.runner.get(h.id);
  expect(run, run.error).toMatchObject({ status: 'waiting', waiting: { kind: 'options' } });
  expect(h.calls).toHaveLength(2); // Product observation and brief extraction only.
  expect((await h.controller.snapshot(h.id)).controls.product_master).toBeUndefined();
}, 60000);
it('reports a zero-byte attachment as a material action, never as successful intake', async () => {
  const h = await setup();
  delete h.job.evidence;
  h.job.input.documents = [{ id: 'empty', name: '00_原生PNG', size: 0, sourceData: '', status: 'attached' }];
  await h.save();
  await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  const run = await h.runner.get(h.id);
  expect(run).toMatchObject({ status: 'blocked', failure: { kind: 'parse' } });
  expect(run.coverage[0].warnings.join()).toContain('附件为空');
  expect(run.waiting).toBeFalsy();
  expect(h.calls.some(prompt => prompt.startsWith('仅根据资料读取等级'))).toBe(false);
}, 60000);

it('recovers invalid intake JSON after an explicit resume without repeating the product observation', async () => {
  const h = await setup(); delete h.job.evidence;
  let grades = 0, observations = 0;
  h.models.text = async (_model, prompt) => {
    if (!prompt.startsWith('仅根据资料读取等级')) { observations++; return '实际产品图观察'; }
    return ++grades <= 2 ? '{"brief_defaults":{"questions":[{"question":"cut off' : JSON.stringify({ document_grades: [], document_grade_gap: 'missing', brief_defaults: { questions: [] } });
  };
  await h.save(); await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  expect(await h.runner.get(h.id)).toMatchObject({ status: 'blocked', failure: { kind: 'validation' } });
  expect(grades).toBe(2); // Repeated identical invalid output stops the repair loop.
  await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  expect(await h.runner.get(h.id)).toMatchObject({ status: 'waiting', waiting: { kind: 'options' } });
  expect(grades).toBe(3); expect(observations).toBe(1);
}, 60000);

it('retains accepted planning pages when a later page fails semantic validation', async () => {
  const h = await setup();
  h.job.researchDone = true; h.job.optionsSource = { type: 'user_message', reference: 'test', quote: '确认选项' };
  await h.controller.command(h.id, 'bind-bundle', Object.fromEntries(['policy', 'product_master', 'requirements', 'copy_master', 'research', 'aesthetics'].map(role => [role, h.controls[role]])));
  let firstPages = 0, secondPages = 0;
  h.models.text = async (_model, prompt) => {
    const role = prompt.match(/本次只编写 (\w+)，/)[1];
    if (role !== 'directions') return JSON.stringify({ [role]: h.controls[role] });
    const rows = h.controls.directions.directions;
    if (prompt.includes('当前页：1；')) { firstPages++; return JSON.stringify({ directions: { directions: [rows[0]] }, _page: { complete: false, next: 'D2,D3' } }); }
    if (++secondPages === 1) return JSON.stringify({ directions: { directions: [{ ...rows[0], core_concept: 'invalid rewrite' }] }, _page: { complete: true } });
    return JSON.stringify({ directions: { directions: rows.slice(1) }, _page: { complete: true } });
  };
  await h.save(); await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  expect(await h.runner.get(h.id)).toMatchObject({ status: 'blocked', failure: { kind: 'validation' } });
  await h.runner.resume(h.id); await h.runner.whenIdle(h.id);
  const run = await h.runner.get(h.id);
  expect(run, run.error).toMatchObject({ status: 'waiting', waiting: { kind: 'outline' } });
  expect(run.outline.directions.directions).toHaveLength(3);
  expect(firstPages).toBe(1); expect(secondPages).toBe(2);
}, 60000);
