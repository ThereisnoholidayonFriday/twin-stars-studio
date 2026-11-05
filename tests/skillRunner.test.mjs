import { it, expect, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { BUILTIN_VERSION } from '../desktop/skill-registry.cjs';
import { fixture, promptFixture, template } from './maxFixture.mjs';
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-runner-'));
afterAll(() => fs.rm(profile, { recursive: true, force: true }));
it('automatically advances the real control plane only after current UI confirmations, then independently reviews and exports', async () => {
  const controller = createMaxController(profile), runId = 'runner';
  const { controls, choices, png } = await fixture(controller, runId);
  const image = 'data:image/png;base64,' + png.toString('base64');
  const generatedImage = 'data:image/png;base64,' + (await sharp(png).resize(256, 256).png().toBuffer()).toString('base64');
  let generated = 0, webViews = 0, queries = 0, finalReports = 0, releaseImage, firstImageStarted;
  const firstStarted = new Promise(resolve => { firstImageStarted = resolve; });
  const firstGate = new Promise(resolve => { releaseImage = resolve; });
  const models = {
    summarize: async (_m, notes) => JSON.stringify(notes),
    call: async (_m, action) => { if (action === 'image') { generated++; if (generated === 1) { firstImageStarted(); await firstGate; } if (generated === 4) throw Object.assign(new Error('Synthetic connection lost after submission'), { taskId: 'paid-task-4' }); return { ok: true, images: [generatedImage] }; } return { ok: true }; },
    query: async (_m, taskId) => { expect(taskId).toBe('paid-task-4'); queries++; return { status: 'completed', images: [generatedImage], taskId }; },
    text: async (_m, prompt, images) => {
      if (prompt.includes('仅根据资料读取等级')) return JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' });
      if (prompt.includes('必须返回仅含')) {
        const roles = prompt.match(/必须返回仅含 (.*?) 的 JSON/)[1].split(',');
        const source = roles.includes('prompt_source') ? await promptFixture((await controller.effective(runId)).controls) : controls;
        return JSON.stringify(Object.fromEntries(roles.map(role => [role, source[role]])));
      }
      if (prompt.startsWith('只修订这张图')) return JSON.stringify({ prompt_sections: { 产品证据与绝对保持: '保持蓝色方形的完整四边，修复实际审核指出的形状问题。' } });
      if (prompt.includes('只返回一份逐图审核')) {
        expect(images.length).toBe(2);
        const result = (await template('visual-qa-delivery/references/qa-result-v6.template.json')).assets[0];
        result.methods = ['actual_image_inspection', 'usage_context_inspection']; result.observations = ['Synthetic test inspection']; result.overall_status = 'pass';
        for (const gate of Object.values(result.hard_gates)) { gate.status = 'pass'; gate.evidence = ['Synthetic test pixels']; }
        result.quality_score = { grade: 'B', total: 100, dimensions: Object.fromEntries(Object.entries({ product_requirements: 25, physical_logic: 20, typography: 20, composition_expression: 25, image_quality: 10 }).map(([k, score]) => [k, { score, observations: ['Synthetic test pixels'] }])) };
        const packet = JSON.parse(prompt.split('控制面审核包:')[1]);
        if (!packet.review_task.includes('Creator self-check') && ++finalReports === 1) result.hard_gates.product_fidelity.status = 'fail';
        if (packet.revision_request) result.revision_check = { revision_id: packet.revision_request.revision_id, changes: packet.revision_request.observable_changes.map(target => ({ target, status: 'pass', evidence: ['Synthetic repaired pixels'] })), protected_items: packet.revision_request.protected_items.map(target => ({ target, status: 'pass', evidence: ['Synthetic protected pixels'] })) };
        return JSON.stringify(result);
      }
      if (prompt.includes('形成套图审核 JSON')) return JSON.stringify({ gates: Object.fromEntries(['within_direction_consistency', 'within_direction_diversity', 'cross_direction_diversity', 'actual_use_readability', 'sequence', 'scope'].map(k => [k, { status: k === 'cross_direction_diversity' ? 'not_applicable' : 'pass', evidence: ['Synthetic test observation'] }])), observations: ['Synthetic test set'] });
      return 'Synthetic fixture observation';
    },
  };
  const runner = createSkillRunner({ profile, controller, models, registry: { content: async () => ({}) }, materials: {}, lovart: {}, web: { tool: async (_id, input) => {
    if (input.tool === 'search_web') return { results: [{ url: 'https://example.com/test' }] };
    if (input.tool === 'view_webpage') webViews++;
    return { url: input.url, title: 'Synthetic source', text: 'Synthetic fixture source', image, nextOffset: null, fetchedAt: new Date().toISOString() };
  } } });
  const model = { id: 'fixture', modelId: 'fixture', baseUrl: 'https://example.com', protocol: 'openai', capabilities: ['chat', 'vision', 'image'] };
  let state = await runner.start({ project: { id: 'test-project', category: 'set', skillBinding: { id: 'twin-stars-agent-max', version: BUILTIN_VERSION }, skillRunId: runId, assets: [{ name: 'Product', url: image, origin: 'import' }] }, prompt: '制作两张测试图', models: [model], settings: { analysisModelId: model.id, visionModelId: model.id, imageModelId: model.id } });
  await runner.whenIdle(state.id); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('options'); expect(generated).toBe(0);
  await expect(runner.confirm(runId, { kind: 'options', version: 'expired', choices, publicQuery: 'test product' })).rejects.toThrow('过期');
  await runner.confirm(runId, { ...state.waiting, choices, publicQuery: 'test product' });
  await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('outline'); expect(generated).toBe(0); expect(webViews).toBeGreaterThan(0);
  await runner.confirm(runId, { ...state.waiting });
  await firstStarted; await runner.pause(runId); releaseImage(); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.status).toBe('paused'); expect(generated).toBe(1); expect(state.inFlight).toBeNull();
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('direction'); expect(generated).toBe(3); expect(state.assets.every(a => a.selfChecked && !a.reviewed)).toBe(true);
  await runner.confirm(runId, { ...state.waiting, direction: 'D1' }); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.status).toBe('blocked'); expect(state.inFlight.taskId).toBe('paid-task-4'); expect(state.attempts).toBe(4);
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId); expect(queries).toBe(1);
  expect(state.status, state.error).toBe('complete'); expect(generated).toBe(5); expect(finalReports).toBe(3);
  expect(state.assets.filter(a => a.directionId === 'D1').every(a => a.reviewed)).toBe(true);
  const canonical = await controller.command(runId, 'validate'); expect(canonical.status).toBe('pass');
  expect((await controller.snapshot(runId)).state.attempts.every(a => a.postprocess_history.some(step => step.operation === 'resize'))).toBe(true);
}, 60000);
