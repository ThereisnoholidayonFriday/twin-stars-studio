import { it, expect, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { BUILTIN_VERSION } from '../desktop/skill-registry.cjs';
import { fixture, promptFixture, template } from './maxFixture.mjs';
import { createDeliveryPackage } from '../desktop/delivery-package.cjs';
import { createAgentLearning } from '../desktop/agent-learning.cjs';
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-runner-'));
const testProfiles = [profile], learningStores = [], runners = [], releaseGates = [];
afterAll(async () => {
  // Release synthetic transport gates before draining workers, including on assertion failure.
  for (const release of releaseGates) release();
  for (const runner of runners) await runner.shutdown();
  for (const store of learningStores) store.close();
  for (const folder of testProfiles) {
    if (path.dirname(folder) !== path.resolve(os.tmpdir()) || !path.basename(folder).startsWith('studio-runner-')) throw new Error('Unexpected cleanup path');
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 30000);
it.each(['unparsed', 'scan-failure'])('keeps intake blocked before summary when materials have %s gaps', async kind => {
  const controller = createMaxController(profile), runId = 'intake-gap-' + kind;
  let modelCalls = 0;
  const runner = createSkillRunner({ profile, controller, registry: { content: async () => ({}) }, models: { text: async () => { modelCalls++; return 'unexpected'; }, summarize: async () => { modelCalls++; return 'unexpected'; } }, materials: {
    analyze: async () => ({ notes: [], coverage: kind === 'unparsed' ? [{ file: '图需.xlsx', total: 0, analyzed: 0, readError: true, warnings: ['读取失败'] }] : [], warnings: kind === 'scan-failure' ? ['图需.xlsx：ENOENT'] : [] }),
    status: async () => ({ files: [] }),
  } });
  runners.push(runner);
  await runner.start({ coordinator: true, project: { id: runId, skillRunId: runId, assets: [], linkedFolders: [{ id: 'source', name: '产品资料' }] }, models: [], settings: {}, prompt: '读取项目资料' });
  await runner.whenIdle(runId);
  const state = await runner.get(runId);
  expect(state.status).toBe('blocked');
  expect(state.error).toContain('补读未完成资料');
  expect(state.coverage[0].readError).toBe(true);
  expect(state.evidence).toBeFalsy();
  expect(modelCalls).toBe(0);
}, 30000); // Includes cold extraction and verification of the pinned Python runtime on Windows.
it.each([false, true, '27-packets'])('automatically advances the real control plane only after current UI confirmations, then independently reviews and exports (Max rules: %s)', async enabled => {
  const extended = enabled === '27-packets';
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-runner-')); testProfiles.push(profile);
  const learning = enabled ? createAgentLearning(profile) : undefined;
  if (learning) {
    learningStores.push(learning);
    const project = { id: 'test-project', messages: [] };
    learning.configure({ project, enabled: true });
    for (const candidate of learning.installPreset({ project }).added) learning.approve({ project, recordId: candidate.id });
  }
  const controller = createMaxController(profile), runId = 'runner';
  const { controls, choices, png } = await fixture(controller, runId);
  if(extended)for(const asset of controls.plan.assets)asset.requirement_ids.push('R-proposal');
  const sourcePackets = new Set();
  const syntheticFragments = Array.from({length:79},(_,i)=>({kind:'text',locator:'Synthetic protocol fixture.txt',relativePath:'fixture.txt',folderId:'synthetic-folder',sourceId:'synthetic-file',version:'synthetic-v1',fileSha256:'f'.repeat(64),sourceStart:i*2400,sourceEnd:(i+1)*2400,text:('Synthetic fixture segment '+i+' ').padEnd(2400,'x')}));
  const syntheticMaterials = extended ? {
    analyze:async()=>({notes:[{source:'Synthetic protocol fixture.txt',note:'Synthetic protocol observation only'}],coverage:[{file:'fixture.txt',total:79,analyzed:79,status:'analyzed'}]}),
    status:async()=>({id:'synthetic-folder',files:[{id:'synthetic-file',relativePath:'fixture.txt',version:'synthetic-v1',sha256:'f'.repeat(64),fragments:79}]}),
    fragments:async(_folder,_file,offset,count)=>syntheticFragments.slice(offset,offset+count),
  } : {};
  // A formal asset with a different requested size needs its own authorized probe.
  for (const asset of controls.plan.assets.filter(a => a.asset_id.endsWith('-1'))) { asset.width = 64; asset.height = 64; asset.output_contract_id = 'detail'; }
  const image = 'data:image/png;base64,' + png.toString('base64');
  const generatedImage = 'data:image/png;base64,' + (await sharp(png).resize(256, 256).png().toBuffer()).toString('base64');
  let productPages = 0, gradeFailure = true, setOutage = true;
  let releaseParallel; const parallelGate = new Promise(resolve => { releaseParallel = resolve; }); let parallelFlights = 0;
  let generated = 0, webViews = 0, queries = 0, finalReports = 0, releaseImage, firstImageStarted;
  const firstStarted = new Promise(resolve => { firstImageStarted = resolve; });
  const firstGate = new Promise(resolve => { releaseImage = resolve; });
  let releaseReading, readingStarted, firstReading = true;
  const readingGate = new Promise(resolve => { releaseReading = resolve; });
  const readingRequest = new Promise(resolve => { readingStarted = resolve; });
  releaseGates.push(releaseParallel, releaseImage, releaseReading);
  const models = {
    summarize: async (_m, notes) => JSON.stringify(notes),
    call: async (_m, action, payload) => { if (action === 'image') { generated++; if (generated === (enabled ? 7 : 5)) { expect(payload.images).toHaveLength(2); expect(payload.prompt).toContain('第一张是当前完整画布'); } if (generated === 1) { firstImageStarted(); await firstGate; } if (generated === 4) throw Object.assign(new Error('Synthetic connection lost after submission'), { taskId: 'paid-task-4' }); if (enabled && [5, 6].includes(generated)) { const ordinal = generated; if (generated === 6) { const job = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'studio-job.json'), 'utf8')); parallelFlights = Object.keys(job.inFlights).length; releaseParallel(); } await parallelGate; if (ordinal === 5) throw Object.assign(new Error('Synthetic parallel reply lost'), { taskId: 'paid-task-5' }); } return { ok: true, images: [generatedImage] }; } return { ok: true }; },
    query: async (_m, taskId) => { expect(['paid-task-4', ...(enabled ? ['paid-task-5'] : [])]).toContain(taskId); queries++; return { status: 'completed', images: [generatedImage], taskId }; },
    text: async (_m, prompt, images, _signal, _system, onProgress) => {
      await onProgress?.({ stage: 'requesting' });
      if (firstReading) { firstReading = false; readingStarted(); await readingGate; }
      if (prompt.includes('仅根据资料读取等级')) {
        if (gradeFailure) { gradeFailure = false; throw new Error('Synthetic intake summary outage'); }
        return JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' });
      }
      if (prompt.includes('必须返回仅含')) {
        const roles = prompt.match(/必须返回仅含 (.*?) 的 JSON/)[1].split(',');
        const source = roles.some(role => ['prompt_source', 'revision_ledger', 'prompt_package'].includes(role)) ? await promptFixture((await controller.effective(runId)).controls) : controls;
        if (roles[0] === 'product_master') {
          productPages++;
          const records = JSON.parse(prompt.split('本包来源记录JSON:')[1].split('\n来源记录结束。')[0]);
          if (extended) {
            const packet=Number(prompt.match(/本次资料包 (\d+)\//)[1]);sourcePackets.add(packet);
            const userIndex=JSON.parse(prompt.split('当前用户要求的跨包来源索引（与文件正文分开，不是新增批准）：')[1].split('\n')[0]);
            const userSource={path:userIndex[0].path,locator:userIndex[0].source_id,quote:'制作两张测试图'};
            const sourcePath=prompt.match(/source.path 写 (inputs\/evidence\/[^，]+)，/)[1];
            const facts=records.filter(row=>row.kind==='original_text').map(row=>({fact_id:'F-'+row.id,text:row.text.slice(0,32),origin:'user_document',status:'proposed',evidence:[{path:sourcePath,locator:row.id,quote:row.text.slice(0,32)}]}));
            return JSON.stringify({product_master:{...(packet===1?{...source.product_master,brand_id:'SYNTHETIC-BRAND',product_category:'Synthetic blue square',evidence_sources:[{source_id:userIndex[0].source_id,locator:userIndex[0].source_id,path:userIndex[0].path}]}:packet===2?{brand_id:'',product_category:''}:{}),facts},
              requirements:{requirements:packet===1?[{...source.requirements.requirements[0],status:'approved',text:'制作两张测试图',source:userSource},{requirement_id:'R-proposal',origin:'agent_proposal',status:'proposed',text:'合成测试建议：保持主体四边完整',source:userSource}]:[]},copy_master:{entries:packet===1?[{copy_id:'COPY-SYNTHETIC',origin:'user_document',status:'proposed',text:facts[0].text,language:'English',source:facts[0].evidence[0]}]:[]},_page:{complete:true,next:''},
              _coverage:records.map(row=>({source_id:row.id,record_ids:facts.filter(f=>f.evidence[0].locator===row.id).map(f=>f.fact_id),reason:'Synthetic fixture: protocol-only source reading'}))});
          }
          const task = records.find(row => row.kind === 'user_request');
          if (prompt.includes('当前页：1；')) {
            const { evidence_views, ...common } = source.product_master;
            const requirements = structuredClone(source.requirements);
            requirements.requirements[0].text = '制作两张测试图';
            requirements.requirements[0].source = { path: prompt.match(/source.path 写 (inputs\/evidence\/[^，]+)，/)[1], locator: task.id, quote: '制作两张测试图' };
            return JSON.stringify({ product_master: common, requirements, copy_master: source.copy_master, _page: { complete: false, next: 'evidence_views' } });
          }
          expect((await controller.snapshot(runId)).controls.product_master).toBeUndefined();
          return JSON.stringify({ product_master: { evidence_views: source.product_master.evidence_views }, _page: { complete: true, next: '' }, _coverage: records.map(row => ({ source_id: row.id, record_ids: row.id === task.id ? ['R1'] : [], reason: row.id === task.id ? 'Recorded request' : 'Product reference observation only' })) });
        }
        return JSON.stringify(Object.fromEntries(roles.map(role => [role, source[role]])));
      }
      if (prompt.startsWith('只修订这张图')) return JSON.stringify({ prompt_sections: { 产品证据与绝对保持: '保持蓝色方形的完整四边，修复实际审核指出的形状问题。' } });
      if (prompt.includes('只返回一份逐图审核')) {
        expect(images.length).toBe(2);
        const result = (await template('visual-qa-delivery/references/qa-result-v6.template.json')).assets[0];
        if (learning) result.learning_checks = learning.list({ project: { id: 'test-project' } }).records.filter(row => row.rule.type === 'visual_check').map(row => ({ ruleId: row.id, status: 'pass', evidence: 'Synthetic fixture pixels match the synthetic test requirement' }));
        result.methods = ['actual_image_inspection', 'usage_context_inspection']; result.observations = ['Synthetic test inspection']; result.overall_status = 'pass';
        for (const gate of Object.values(result.hard_gates)) { gate.status = 'pass'; gate.evidence = ['Synthetic test pixels']; }
        result.quality_score = { grade: 'B', total: 100, dimensions: Object.fromEntries(Object.entries({ product_requirements: 25, physical_logic: 20, typography: 20, composition_expression: 25, image_quality: 10 }).map(([k, score]) => [k, { score, observations: ['Synthetic test pixels'] }])) };
        const packet = JSON.parse(prompt.split('控制面审核包:')[1]);
        if (!packet.review_task.includes('Creator self-check')) expect(_m.id).toBe('reviewer');
        if (!packet.review_task.includes('Creator self-check') && ++finalReports === 1) result.hard_gates.product_fidelity.status = 'fail';
        if (packet.revision_request) result.revision_check = { revision_id: packet.revision_request.revision_id, changes: packet.revision_request.observable_changes.map(target => ({ target, status: 'pass', evidence: ['Synthetic repaired pixels'] })), protected_items: packet.revision_request.protected_items.map(target => ({ target, status: 'pass', evidence: ['Synthetic protected pixels'] })) };
        return JSON.stringify(result);
      }
      if (prompt.includes('形成套图审核 JSON')) return JSON.stringify({ gates: Object.fromEntries(['within_direction_consistency', 'within_direction_diversity', 'cross_direction_diversity', 'actual_use_readability', 'sequence', 'scope'].map(k => [k, { status: !enabled && k === 'cross_direction_diversity' ? 'not_applicable' : 'pass', evidence: ['Synthetic test observation'] }])), observations: ['Synthetic test set'] });
      if (prompt.includes('检查这组实际套图') && setOutage) { setOutage = false; throw new Error('Synthetic set reviewer outage'); }
      return 'Synthetic fixture observation';
    },
  };
  const runner = createSkillRunner({ profile, controller, models, learning, registry: { content: async () => ({}) }, materials: syntheticMaterials, lovart: {}, web: { tool: async (_id, input) => {
    if (input.tool === 'search_web') return { results: [{ url: 'https://example.com/test' }] };
    if (input.tool === 'view_webpage') webViews++;
    return { url: input.url, title: 'Synthetic source', text: 'Synthetic fixture source', image, nextOffset: null, fetchedAt: new Date().toISOString() };
  } } });
  runners.push(runner);
  const model = { id: 'fixture', modelId: 'fixture', baseUrl: 'https://example.com', protocol: 'openai', concurrency: enabled ? 2 : 1, capabilities: ['chat', 'vision', 'image', 'edit'] };
  const input = { coordinator: true, project: { id: 'test-project', category: 'quick', skillBinding: { id: 'custom-copy-skill', version: 'custom-v1' }, skillRunId: runId, assets: [{ name: 'Product', url: image, origin: 'import' }],...(extended?{linkedFolders:[{id:'synthetic-folder',name:'27 packet synthetic protocol fixture'}]}:{}) }, prompt: '制作两张测试图', models: [model, { ...model, id: 'reviewer' }], settings: { analysisModelId: model.id, visionModelId: model.id, imageModelId: model.id, reviewModelId: 'reviewer' } };
  const results = await Promise.all([runner.start(input), runner.start(input)]);
  expect(results[0].id).toBe(results[1].id);
  expect(input.project.skillBinding.id).toBe('custom-copy-skill');
  let state = results[0];
  await readingRequest;
  state = await runner.get(runId);
  expect(state.workerActive).toBe(true);
  expect(state.coordinator.productReferences).toBe(1);
  expect(state.activity.model.stage).toBe('requesting');
  expect(state.activity.model.requestedAt).toBeTruthy();
  expect(state.activity.completedCalls || 0).toBe(0);
  expect(JSON.parse(await fs.readFile(path.join(controller.root(runId), 'studio-progress.json'), 'utf8')).stagedImages).toBe(1);
  releaseReading();
  await runner.whenIdle(state.id); state = await runner.get(runId);
  expect(state.activity.completedCalls).toBeGreaterThan(0);
  expect(state.workerActive).toBe(false);
  expect(state.status).toBe('blocked');
  expect(state.error).toContain('intake summary outage');
  expect(state.evidence).toBeFalsy();
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('options'); expect(generated).toBe(0);
  expect(state.evidence).toContain('制作两张测试图');
  expect(state.evidence).toContain('Synthetic fixture observation');
  await runner.control(runId, 'step-mode', {mode:'manual'});
  await expect(runner.confirm(runId, { kind: 'options', version: 'expired', choices, publicQuery: 'test product' })).rejects.toThrow('过期');
  const confirmation = { ...state.waiting, choices, publicQuery: 'test product', notes: '保持蓝色产品，不添加额外文案。' };
  const accepted = runner.confirm(runId, confirmation);
  await expect(runner.confirm(runId, confirmation)).rejects.toThrow('正在提交');
  await accepted;
  await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('stage');
  expect(state.waiting.stage).toBe('intake');
  for (const stage of ['intake', 'requirements', 'research']) {
    expect(state.waiting.stage, state.error).toBe(stage);
    await expect(runner.confirm(runId,{...state.waiting,version:'stale-stage'})).rejects.toThrow('过期');
    await runner.confirm(runId,{...state.waiting});await runner.whenIdle(runId);state=await runner.get(runId);
  }
  expect(state.waiting?.kind, state.error).toBe('outline'); expect(generated).toBe(0); expect(webViews).toBeGreaterThan(0);
  if(extended)expect((await controller.snapshot(runId)).controls.copy_master.entries[0].status).toBe('proposed');
  await runner.control(runId, 'step-mode', {mode:'auto'});
  expect(state.coordinator.goal).toContain('保持蓝色产品');
  await expect(runner.control(runId, 'revise', { waitingVersion: 'old-question', request: '修改' })).rejects.toThrow('问题已更新');
  const jobPath = path.join(controller.root(runId), 'studio-job.json');
  const changed = JSON.parse(await fs.readFile(jobPath, 'utf8'));
  changed.outlineDraft.plan.assets[0].purpose = 'updated product';
  await fs.writeFile(jobPath, JSON.stringify(changed));
  await expect(runner.confirm(runId, { ...state.waiting })).rejects.toThrow('当前资料或大纲已更新');
  expect(generated).toBe(0);
  state = await runner.get(runId);
  await runner.confirm(runId, { ...state.waiting });
  await Promise.race([firstStarted,runner.whenIdle(runId).then(async()=>{const stopped=await runner.get(runId);throw Error('Generation never started: '+(stopped.error||stopped.label));})]); await runner.pause(runId);
  expect(JSON.parse(await fs.readFile(jobPath, 'utf8')).input).toBeUndefined();
  releaseImage(); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.status).toBe('paused'); expect(generated).toBe(1); expect(state.inFlight).toBeNull();
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('direction'); expect(generated).toBe(3); expect(state.assets.every(a => a.selfChecked && !a.reviewed)).toBe(true);
  // A persisted old question must not authorize whichever image happens to be current.
  const oldQuestion = JSON.parse(await fs.readFile(jobPath, 'utf8'));
  oldQuestion.waiting.version = 'previous-sample-version';
  await fs.writeFile(jobPath, JSON.stringify(oldQuestion));
  await expect(runner.confirm(runId, { ...oldQuestion.waiting, direction: 'D1' })).rejects.toThrow('样图确认已过期');
  expect((await controller.snapshot(runId)).state.approvals.production?.valid).not.toBe(true);
  state = await runner.get(runId);
  await expect(runner.confirm(runId, { ...state.waiting, directions: ['D1','D4'] })).rejects.toThrow('有效');
  await expect(runner.confirm(runId, { ...state.waiting, directions: ['D1','D1'] })).rejects.toThrow('有效');
  if (enabled) {
    const status = await controller.command(runId, 'status');
    const scope = {source:{type:'user_message',reference:'test:multi',quote:'Synthetic all direction selection'},scope_hash:status.production_scope_hash,sample_image_bindings:status.sample_image_bindings,approved_asset_ids:controls.plan.assets.map(a=>a.asset_id),max_total_attempts:12};
    await expect(controller.command(runId,'approve-production',scope)).rejects.toThrow('matching Studio v2 selection');
    await expect(controller.command(runId,'approve-production',{...scope,studio_selection_version:2,selected_direction_ids:['D1','D2']})).rejects.toThrow('matching Studio v2 selection');
    expect((await controller.snapshot(runId)).state.approvals.production?.valid).not.toBe(true);
  }
  await runner.confirm(runId, { ...state.waiting, ...(enabled ? { directions: ['D3','D1','D2'] } : { direction: 'D1' }) }); await runner.whenIdle(runId); state = await runner.get(runId);
  const productionScope = (await controller.snapshot(runId)).state.approvals.production;
  expect(productionScope.asset_ids).toHaveLength(enabled ? 6 : 2);
  if (enabled) expect(productionScope).toMatchObject({studio_selection_version:2,selected_direction_ids:['D1','D2','D3'],max_total_attempts:12});
  expect(state.status).toBe('blocked'); expect(state.error).toContain('规格尚未实测');
  expect(generated).toBe(3); expect(state.attempts).toBe(3);
  const probe = state.assetTasks.find(a => a.assetId === 'D1-1');
  await expect(runner.control(runId, 'authorize-probe', { assetId: probe.assetId, version: 'stale' })).rejects.toThrow('规格或额度已更新');
  await runner.control(runId, 'authorize-probe', { assetId: probe.assetId, version: probe.probeVersion }); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.assetTasks.find(a => a.assetId === 'D1-1').ceiling).toBe(3);
  expect(state.status).toBe('blocked'); expect(state.inFlight.taskId).toBe('paid-task-4'); expect(state.attempts).toBe(4);
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId); expect(queries).toBe(1);
  if (enabled) {
    expect(state.inFlight.taskId).toBe('paid-task-5'); expect(state.attempts).toBe(6);
    expect(Object.keys((await controller.snapshot(runId)).state.selected_candidates)).toHaveLength(5);
    const pending = JSON.parse(await fs.readFile(jobPath, 'utf8')); expect(Object.keys(pending.inFlights)).toHaveLength(1);
    await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId); expect(queries).toBe(2); expect(generated).toBe(6);
  }
  expect(state.status).toBe('blocked'); expect(state.error).toContain('set reviewer outage');
  expect(finalReports).toBe(enabled ? 6 : 2);
  expect(state.coordinator.reviewedAssets).toBe(enabled ? 5 : 1);
  state = await runner.control(runId, 'export-partial');
  expect(state.deliveryInfo.status).toBe('partial');
  expect(state.deliveryInfo.assetIds).toEqual(enabled ? ['D1-1','D2-0','D2-1','D3-0','D3-1'] : ['D1-1']);
  expect(state.deliveryInfo.unfinished.map(a => a.asset_id)).toEqual(['D1-0']);
  const packages = createDeliveryPackage(controller);
  const partial = await packages.exportTo(runId, profile, state.deliveryInfo.version);
  expect(await fs.readFile(path.join(partial.directory, 'delivery-manifest.json'), 'utf8')).toContain('not_certified_by_partial_export');
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  if (enabled) expect(parallelFlights).toBe(2);
  expect(state.status, state.error).toBe('complete'); expect(generated).toBe(enabled ? 7 : 5); expect(finalReports).toBe(enabled ? 7 : 3);
  expect(state.managed).toBe(true);
  expect((await runner.forProject('test-project')).id).toBe(runId);
  expect(await runner.forProject('unrelated-project')).toBeNull();
  expect(state.coordinator.reviewedAssets).toBe(enabled ? 6 : 2);
  expect(state.coordinator.setReviewPassed).toBe(true);
  await expect(runner.image(runId, state.assets[0].assetId, 'stale-attempt')).rejects.toThrow('版本已更新');
  expect(state.assets.filter(a => a.directionId === 'D1').every(a => a.reviewed)).toBe(true);
  expect(state.assetTasks.find(a => a.assetId === 'D1-0')).toMatchObject({ used: 2, ceiling: 2, status: 'passed' });
  expect(state.deliveryInfo).toMatchObject({ status: 'complete', stale: false, assetIds: enabled ? ['D1-0','D1-1','D2-0','D2-1','D3-0','D3-1'] : ['D1-0', 'D1-1'] });
  const downloaded = await packages.image(runId, 'D1-0', state.deliveryInfo.version);
  expect(downloaded.source).toMatch(/^data:image\/png;base64,/);
  await expect(packages.image(runId,'D1-0','stale')).rejects.toThrow('版本已更新');
  await expect(packages.image(runId,'not-in-scope',state.deliveryInfo.version)).rejects.toThrow('交付范围');
  const exported = await packages.exportTo(runId, profile, state.deliveryInfo.version);
  const contents = await fs.readdir(exported.directory);
  expect(contents).toEqual(expect.arrayContaining(['overview.html', 'D1-0.png', 'D1-0.prompt.txt', 'D1-0.product-reference.png', 'D1-0.review.json', 'delivery-manifest.json', 'set-review.json']));
  expect(productPages).toBe(extended?27:2);
  if(extended){
    expect(sourcePackets.size).toBe(27);
    const coverage=JSON.parse(await fs.readFile(path.join(controller.root(runId),'inputs/source-control-coverage.json'),'utf8'));
    expect(coverage.sourceRecoveries.flatMap(r=>r.envelopeRepairs||[]).filter(r=>r.beforePresent && r.before === '' && ['brand_id','product_category'].includes(r.field))).toHaveLength(2);
    expect((await controller.snapshot(runId)).controls.product_master.facts).toHaveLength(79);
    expect((await controller.snapshot(runId)).controls.copy_master.entries[0].status).toBe('confirmed');
    expect((await controller.snapshot(runId)).state.approvals.plan.approved_requirement_ids).toEqual(['R-proposal']);
    const confirmationFiles=(await fs.readdir(path.join(controller.root(runId),'inputs'))).filter(name=>name.startsWith('supplied-copy-confirmation-'));
    expect(confirmationFiles).toHaveLength(1);
  }
  const canonical = await controller.command(runId, 'validate'); expect(canonical.status).toBe('pass');
  expect((await controller.snapshot(runId)).state.attempts.every(a => a.postprocess_history.some(step => step.operation === 'resize'))).toBe(true);
  if (learning) {
    const saved = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'studio-job.json'), 'utf8'));
    expect(learning.context({ binding: saved.learning }).rules).toHaveLength(14);
    expect(learning.history({ project: input.project }).filter(row => row.kind === 'check').length).toBeGreaterThan(5);
    expect(saved.learningReviewPending).toBe(false);
  }
}, 180000); // Full real-Python lifecycle, including cold Windows CI filesystem work; all assertions remain required.
