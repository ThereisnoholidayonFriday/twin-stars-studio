import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { atomic } from '../desktop/service-storage.cjs';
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
  const { png } = await fixture(controller, id);
  const calls = [];
  const model = { id: 'analysis', modelId: 'synthetic', capabilities: ['text', 'vision'] };
  const input = { id: 'test-project', assets: [{ id: 'product', name: 'product.png', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [], requirements: [] };
  const job = { id, projectId: input.id, status: 'paused', createdAt: new Date().toISOString(), input, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id }, prompt: '开始完整流程', evidence: 'previous evidence', coverage: [], gradeInfo: { document_grades: [] } };
  const runner = createSkillRunner({ profile, controller, materials: {}, registry: { content: async () => { throw Error('Must confirm options before authoring'); } }, models: {
    summarize: async () => '产品资料已读完',
    text: async (_model, prompt) => { calls.push(prompt); return prompt.startsWith('仅根据资料读取等级') ? JSON.stringify({ document_grades: [], document_grade_gap: 'no_document', brief_defaults: { questions: [] } }) : '实际产品图观察'; },
  } });
  sessions.push({ runner, profile });
  return { runner, controller, id, job, input, model, calls, save: () => atomic(path.join(controller.root(id), 'studio-job.json'), job) };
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
