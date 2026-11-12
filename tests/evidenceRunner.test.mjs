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
  for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true });
});

it.each(['transport', 'syntax', 'semantics', 'binding'])('authors all original packets and resumes a %s failure without replaying accepted packets', async failure => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-evidence-runner-'));
  directories.push(profile);
  const controller = createMaxController(profile), runId = 'evidence-runner';
  const { choices, png } = await fixture(controller, runId);
  const original = Array.from({ length: 250 }, (_, i) => `原文 ${i}：固定尺寸128×128，保留蓝色产品形状；这句必须保留为准确文案 COPY-${i}。`).join('\n') + '\n最终文案 ORIGINAL-TAIL-DO-NOT-LOSE';
  const packetCalls = new Map(); let outage = true, repaired = false;
  const command = controller.command.bind(controller);
  controller.command = async (id, action, value, ...rest) => {
    if (failure === 'binding' && outage && action === 'bind-bundle' && value?.product_master && value?.requirements && value?.copy_master) throw new Error('Synthetic final bundle validation failure');
    return command(id, action, value, ...rest);
  };
  const models = {
    summarize: async () => '仅供导航：摘要故意不含原文和末尾文案。',
    text: async (_config, prompt) => {
      if (prompt.startsWith('仅根据资料读取等级')) return JSON.stringify({ document_grades: [], document_grade_gap: 'no_document' });
      if (!prompt.includes('必须返回仅含')) return '简短观察，不替代原文。';
      const packetIndex = Number(prompt.match(/本次资料包 (\d+)\//)[1]);
      packetCalls.set(packetIndex, (packetCalls.get(packetIndex) || 0) + 1);
      if (packetIndex === 2 && outage && failure === 'transport') throw new Error('Synthetic second-packet timeout');
      if (packetIndex === 2 && outage && failure === 'syntax') return '{"requirements":{"requirements":[{"text":"truncated';
      const records = JSON.parse(prompt.split('本包来源记录JSON:')[1].split('\n来源记录结束。')[0]);
      const sourcePath = prompt.match(/source.path 写 (inputs\/evidence\/[^，]+)，/)[1];
      const record = records.find(row => row.kind === 'original_text') || records.find(row => row.kind === 'user_request');
      const tail = records.find(row => row.kind === 'original_text' && row.text.includes('ORIGINAL-TAIL-DO-NOT-LOSE'));
      const reqId = record ? 'R-' + record.id : undefined;
      const requirement = record && { requirement_id: reqId, origin: record.kind === 'user_request' ? 'user_message' : 'user_file', status: 'confirmed', text: record.text.slice(0, 40), source: { path: sourcePath, locator: record.id, quote: record.text.slice(0, 40) } };
      if (packetIndex === 1 && !repaired) {
        repaired = true;
        requirement.source.quote = 'THIS QUOTE DOES NOT EXIST';
      }
      if (packetIndex === 2 && outage && failure === 'semantics') requirement.source.quote = 'THIS QUOTE DOES NOT EXIST';
      const entries = tail ? [{ copy_id: 'TAIL-COPY', text: 'ORIGINAL-TAIL-DO-NOT-LOSE', language: 'en', origin: 'user_file', status: 'confirmed', requirement_id: reqId, occurrences: 1, source: { path: sourcePath, locator: tail.id, quote: '最终文案 ORIGINAL-TAIL-DO-NOT-LOSE' }, claim_evidence_ids: [] }] : [];
      const views = records.flatMap(row => row.image ? [{ ...row.image }] : row.images || []);
      return JSON.stringify({
        product_master: { ...(packetIndex === 1 ? { facts: [], invariants: ['保持蓝色产品形状'] } : {}), evidence_views: views },
        requirements: { requirements: requirement ? [requirement] : [] }, copy_master: { entries },
        _page: { complete: true, next: '' },
        _coverage: records.map(row => ({ source_id: row.id, record_ids: row.id === record?.id ? [reqId] : row.id === tail?.id ? ['TAIL-COPY'] : [], reason: row.id === record?.id ? '固定要求' : row.id === tail?.id ? '逐字文案' : '已检查，无新增要求' })),
      });
    },
  };
  const runner = createSkillRunner({ profile, controller, models, registry: { content: async () => ({}) }, materials: {} });
  runners.push(runner);
  const model = { id: 'model', modelId: 'model', baseUrl: 'https://example.invalid', protocol: 'openai', capabilities: ['text', 'vision', 'edit', 'image'] };
  await runner.start({ coordinator: true, project: { id: 'test-project', skillRunId: runId, assets: [{ id: 'blue', name: 'Product', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [{ id: 'original', name: '需求.txt', content: original }] }, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id, imageModelId: model.id }, prompt: '根据资料制作图片。' });
  await runner.whenIdle(runId);
  let state = await runner.get(runId);
  expect(state.waiting?.kind, state.error).toBe('options');
  expect(state.evidence).not.toContain('ORIGINAL-TAIL-DO-NOT-LOSE');
  expect(state.evidencePackage.packets).toBeGreaterThan(1);
  const raw = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'inputs/source-texts.json'), 'utf8'));
  expect(raw.map(row => row.text).join('')).toBe(original);
  await runner.control(runId, 'step-mode', { mode: 'manual' });
  await runner.confirm(runId, { ...state.waiting, choices, publicQuery: '蓝色产品' });
  await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.stage, state.error).toBe('intake');
  await runner.confirm(runId, { ...state.waiting });
  await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.status).toBe('blocked');
  expect(state.error).toContain(failure === 'transport' ? 'second-packet timeout' : failure === 'syntax' ? '结果格式仍不完整' : failure === 'binding' ? 'final bundle validation' : '来源引文');
  if (failure !== 'transport') expect(state.failure.kind).toBe('validation');
  const firstCalls = packetCalls.get(1);
  if (failure === 'binding') expect(firstCalls).toBeGreaterThanOrEqual(2);
  else expect(firstCalls).toBe(2); // Original response + bounded quote repair.
  expect((await controller.snapshot(runId)).controls.requirements).toBeUndefined();
  outage = false;
  await runner.resume(runId); await runner.whenIdle(runId); state = await runner.get(runId);
  expect(state.waiting?.stage, state.error).toBe('requirements');
  expect(packetCalls.get(1)).toBe(firstCalls + (failure === 'binding' ? 1 : 0));
  expect(state.copies.find(row => row.copy_id === 'TAIL-COPY').text).toBe('ORIGINAL-TAIL-DO-NOT-LOSE');
  const audit = JSON.parse(await fs.readFile(path.join(controller.root(runId), 'inputs/source-control-coverage.json'), 'utf8'));
  expect(new Set(audit.sources.map(row => row.source_id)).size).toBe(state.evidencePackage.records);
  expect(audit.quoteChecks.find(row => row.id === 'TAIL-COPY')).toMatchObject({ quoteVerified: true, originalText: true });
}, 60000);
