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
  for (const dir of directories.splice(0)) {
    if (path.dirname(path.resolve(dir)) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('fact-reference-runner-')) throw Error('Unexpected cleanup');
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it.each(['open-page', 'completed-packet', 'typed-legacy', 'unknown-source', 'unresolved-node', 'coverage'])('restores legacy fact references and keeps durable budgets through restart (%s)', async mode => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'fact-reference-runner-')); directories.push(profile);
  const controller = createMaxController(profile), runId = 'fact-recovery';
  const { choices, png } = await fixture(controller, runId);
  let outage = true; const calls = [];
  const models = { summarize: async () => '资料已读', text: async (_model, prompt) => {
    if (prompt.startsWith('仅根据资料读取等级')) return JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' });
    if (prompt.startsWith('仅修复指定要求')) throw Error('Unexpected field repair');
    if (!prompt.includes('必须返回仅含')) return '产品观察';
    const packet = Number(prompt.match(/本次资料包 (\d+)\//)[1]), page = Number(prompt.match(/当前页：(\d+)/)[1]); calls.push([packet, page]);
    if (outage && (mode === 'open-page' ? page === 2 : packet === 2)) throw Error('Synthetic interrupt after accepted facts');
    const records = JSON.parse(prompt.split('本包来源记录JSON:')[1].split('\n来源记录结束。')[0]);
    return JSON.stringify({ product_master: { ...(packet === 1 && page === 1 ? { invariants: ['保持产品结构'] } : {}),
      facts: packet === 1 && page === 1 ? [{ fact_id: 'F-user', text: '用户选择近圆', origin: 'user_request', status: 'proposed', evidence: mode === 'unresolved-node' ? ['E-never-returned'] : [{ path: 'user_request', locator: mode === 'unknown-source' ? 'SRC-unknown' : 'user_request', quote: '近圆' }] }] : [],
      evidence_views: records.flatMap(row => row.image ? [row.image] : row.images || []) },
      requirements: { requirements: [] }, copy_master: { entries: [] }, _page: { complete: mode !== 'open-page' || page > 1, next: mode === 'open-page' && page === 1 ? 'remaining records' : '' },
      _coverage: records.map(row => ({ source_id: row.id, record_ids: mode === 'coverage' ? ['INV-not-a-fact'] : [], reason: '已读取' })) });
  } };
  const create = () => { const runner = createSkillRunner({ profile, controller, models, registry: { content: async () => ({}) }, materials: {} }); runners.push(runner); return runner; };
  let runner = create();
  const model = { id: 'model', modelId: 'model', baseUrl: 'https://example.invalid', protocol: 'openai', capabilities: ['text', 'vision', 'edit', 'image'] };
  await runner.start({ coordinator: true, project: { id: 'test-project', skillRunId: runId, assets: [{ id: 'blue', name: 'Product', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [{ id: 'doc', name: '需求.txt', content: '产品规格100 cm。'.repeat(['completed-packet','typed-legacy'].includes(mode) ? 1600 : 1) }] }, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id, imageModelId: model.id }, prompt: '近圆' });
  await runner.whenIdle(runId); let state = await runner.get(runId);
  await runner.control(runId, 'step-mode', { mode: 'manual' });
  await runner.confirm(runId, { ...state.waiting, choices, publicQuery: '产品' }); await runner.whenIdle(runId); state = await runner.get(runId);
  await runner.confirm(runId, { ...state.waiting }); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.status, state.error).toBe('blocked');
  const dir = path.join(controller.root(runId), 'checkpoints');
  const candidates = await Promise.all((await fs.readdir(dir)).filter(name => name.startsWith('source-controls-')).map(async name => ({ name, state: JSON.parse(await fs.readFile(path.join(dir, name), 'utf8')) })));
  const checkpoint = candidates.find(row => ['unknown-source', 'coverage'].includes(mode) ? row.state.pendingSourcePage : row.state.result.product_master?.facts?.length);
  await runner.shutdown();
  if (['unknown-source', 'unresolved-node', 'coverage'].includes(mode)) {
    const before = calls.length, guard = await fs.readFile(path.join(dir, checkpoint.state.guardId + '.json'), 'utf8');
    runner = create(); await runner.resume(runId); await runner.whenIdle(runId);
    expect((await runner.get(runId)).status).toBe('blocked'); expect(calls).toHaveLength(before);
    if (mode === 'coverage') expect((await runner.get(runId)).failure.code).toBe('SOURCE_COVERAGE_UNKNOWN_RECORDS');
    if (mode === 'unresolved-node') expect((await runner.get(runId)).failure.code).toBe('FACT_REFERENCE_UNKNOWN');
    expect(await fs.readFile(path.join(dir, checkpoint.state.guardId + '.json'), 'utf8')).toBe(guard);
    return;
  }
  // Emulate a pre-fix accepted checkpoint; only the isolated test profile is edited.
  checkpoint.state.result.product_master.facts[0].evidence = [{ path: 'user_request', locator: 'user_request', quote: '近圆' }];
  checkpoint.state.referenceRepairs = [];
  if (mode === 'typed-legacy') {
    checkpoint.state.result.product_master.invariants.push({ invariant_id:'P-old',text:'保留近圆轮廓',evidence:[{path:'user_request',locator:'user_request',quote:'近圆'}] });
    checkpoint.state.result.product_master.unknown_regions=[{unknown_id:'G-old',text:'待后续包提供清晰结构照片',evidence:[]}];
    checkpoint.state.coverage[0].record_ids.push('P-old','G-old');
    for(const row of checkpoint.state.coverage) { delete row.coverage_version;delete row.record_refs; }
    delete checkpoint.state.coverageAudit;
  }
  checkpoint.state.guard.calls = 15; checkpoint.state.guard.sourceRepairs = { historical: 2 };
  await fs.writeFile(path.join(dir, checkpoint.name), JSON.stringify(checkpoint.state));
  await fs.writeFile(path.join(dir, checkpoint.state.guardId + '.json'), JSON.stringify(checkpoint.state.guard));
  outage = false; runner = create(); await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.stage, state.error).toBe('requirements');
  expect(calls.filter(([packet, page]) => packet === 1 && page === 1)).toHaveLength(1);
  const audit = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'inputs/source-control-coverage.json'), 'utf8'));
  expect(audit.savedSourceRecoveries).toHaveLength(1);
  expect(audit.savedSourceRecoveries[0]).toMatchObject({ modelCalls: 0, semanticValidation: 'not_performed' });
  expect(audit.referenceRepairs.filter(row => row.recordId === 'F-user')).toHaveLength(1);
  if (mode === 'typed-legacy') {
    expect(audit.coverageVersion).toBe('source-coverage-2');
    const targets=audit.sources.flatMap(row=>row.record_refs);
    expect(targets.find(row=>row.record_id==='P-old')).toMatchObject({kind:'protection',state:'source_bound'});
    expect(targets.find(row=>row.record_id==='G-old')).toMatchObject({kind:'gap',state:'unresolved',evidence_source_ids:[]});
    const saved=JSON.parse(await fs.readFile(path.join(dir,checkpoint.name),'utf8'));
    expect(saved.coverageAudit).toMatchObject({modelCalls:0});
    expect(saved.result.product_master.unknown_regions).toEqual(checkpoint.state.result.product_master.unknown_regions);
  }
  const guard = JSON.parse(await fs.readFile(path.join(dir, checkpoint.state.guardId + '.json'), 'utf8'));
  expect(guard.calls).toBe(mode === 'open-page' ? 16 : 15); expect(guard.sourceRepairs).toEqual({ historical: 2 });
  const bound = (await controller.snapshot(runId)).controls.product_master.facts[0];
  expect(bound).toMatchObject({ fact_id: 'F-user', text: '用户选择近圆', origin: 'user_message', status: 'proposed' });
  expect(bound.evidence[0].locator).toMatch(/^SRC-/);
  const authored=JSON.parse(await fs.readFile(path.join(controller.root(runId),'inputs/source-controls-authored.json'),'utf8'));
  expect(authored.product_master.facts[0].origin).toBe('user_request');
  const adapter=JSON.parse(await fs.readFile(path.join(controller.root(runId),'inputs/source-control-adapter.json'),'utf8'));
  expect(adapter.changes).toContainEqual({rule:'user-origin-alias',role:'product_master',id:'F-user',before:'user_request',after:'user_message'});
}, 60000);
