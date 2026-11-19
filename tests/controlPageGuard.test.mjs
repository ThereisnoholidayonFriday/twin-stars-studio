import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { guardIdentity, loadPageGuard, savePageGuard } from '../desktop/control-page-guard.cjs';
import { reservePage, observePage } from '../desktop/control-progress.cjs';
import { atomic, read } from '../desktop/service-storage.cjs';
import { createMaxController } from '../desktop/max-controller.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { fixture } from './maxFixture.mjs';

const profiles = [], runners = [];
afterEach(async () => {
  for (const runner of runners.splice(0)) await runner.shutdown();
  for (const profile of profiles.splice(0)) {
    if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('page-guard-')) throw Error('Unsafe cleanup');
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 30000);
async function directory() { const value = await fs.mkdtemp(path.join(os.tmpdir(), 'page-guard-')); profiles.push(value); return value; }
const model = { id: 'model', modelId: 'synthetic', baseUrl: 'https://model.example/v1', protocol: 'openai', maxOutputTokens: 8192, capabilities: ['text', 'vision'] };

it('binds guards to actual evidence and model capability rather than display configuration', () => {
  const identity = guardIdentity('source', { evidence: 'v1', role: 'facts' }, model);
  expect(guardIdentity('source', { role: 'facts', evidence: 'v1' }, { ...model, id: 'renamed', name: 'New label', status: 'connected', testedAt: 'tomorrow' })).toBe(identity);
  for (const changed of [{ modelId: 'v2' }, { baseUrl: 'https://other.example' }, { chatPath: '/new-route' }, { maxOutputTokens: 16384 }]) expect(guardIdentity('source', { evidence: 'v1', role: 'facts' }, { ...model, ...changed })).not.toBe(identity);
  expect(guardIdentity('source', { evidence: 'v2', role: 'facts' }, model)).not.toBe(identity);
});

it('shares the forty reservations across changing repair caches and process restarts', async () => {
  const file = path.join(await directory(), 'stable-guard.json');
  for (let attempt = 0; attempt < 40; attempt++) {
    const guard = await loadPageGuard(file, 'different-correction-' + attempt, {});
    await savePageGuard(file, reservePage({ guard }));
  }
  const restarted = await loadPageGuard(file, 'yet-another-correction', {});
  expect(restarted.calls).toBe(40);
  expect(() => reservePage({ guard: restarted })).toThrow('持久分页');
});

it('imports an invalid historical 157-page cache before resetting its contents', async () => {
  const file = path.join(await directory(), 'stable-guard.json');
  const legacy = { page: 157, merged: { rows: [] }, invalidReason: 'binder rejected the complete document', guard: { calls: 2 } };
  const guard = await loadPageGuard(file, 'old-cache', legacy);
  expect(guard.calls).toBe(157);
  expect(() => reservePage({ guard })).toThrow('持久分页');
  expect((await loadPageGuard(file, 'old-cache', legacy)).calls).toBe(157);
});

it('counts separate historical repair caches once without recounting new shared checkpoints', async () => {
  const file = path.join(await directory(), 'stable-guard.json');
  await loadPageGuard(file, 'old-a', { page: 20 });
  await loadPageGuard(file, 'old-b', { page: 21 });
  expect((await loadPageGuard(file, 'old-a', { page: 20 })).calls).toBe(41);
  expect((await loadPageGuard(file, 'new-c', { page: 10, guardId: 'stable-guard', guard: { calls: 41 } })).calls).toBe(41);
});

it('retains no-progress and stopped state across repair identities and restarts', async () => {
  const file = path.join(await directory(), 'stable-guard.json'), result = { requirements: [] };
  for (let attempt = 0; attempt < 3; attempt++) {
    let guard = await loadPageGuard(file, 'repair-' + attempt, {});
    guard = reservePage({ result, guard });
    guard = observePage({ result, guard }, { ...result, _coverage: [{ reason: String(attempt) }] }, 'new-cursor-' + attempt, false).guard;
    await savePageGuard(file, guard);
  }
  const restarted = await loadPageGuard(file, 'repair-4', {});
  expect(restarted).toMatchObject({ calls: 3, noProgress: 3, stopped: 'CONTROL_NO_PROGRESS' });
  expect(() => reservePage({ guard: restarted })).toThrow('持久分页');
});

it('recovers the durable counter from a checkpoint if its guard file is missing', async () => {
  const file = path.join(await directory(), 'stable-guard.json');
  const guard = await loadPageGuard(file, 'new-cache', { page: 157, guardId: 'stable-guard', guard: { calls: 40 } });
  expect(guard.calls).toBe(157);
  expect(() => reservePage({ guard })).toThrow('持久分页');
});

it('preserves authored roles on binder rejection and resumes without new inference', async () => {
  const profile = await directory(), controller = createMaxController(profile), id = 'guard-integration';
  const { controls } = await fixture(controller, id);
  await controller.command(id, 'bind-bundle', Object.fromEntries(['policy', 'product_master', 'requirements', 'copy_master', 'research', 'aesthetics'].map(role => [role, controls[role]])));
  const command = controller.command;
  controller.command = async (run, action, value, options) => {
    if (action === 'bind-bundle' && value?.research) throw Error('Synthetic semantic rejection');
    return command(run, action, value, options);
  };
  const job = { id, projectId: 'test-project', status: 'paused', createdAt: new Date().toISOString(), input: { id: 'test-project', assets: [], documents: [] }, models: [model], settings: { analysisModelId: model.id, visionModelId: model.id }, prompt: '开始完整流程', evidence: 'stable supplied evidence', evidenceImages: [], optionsSource: { type: 'user_message', reference: 'test', quote: '确认选项' } };
  await atomic(path.join(controller.root(id), 'studio-job.json'), job);
  const runner = createSkillRunner({ profile, controller, registry: {}, materials: {}, web: { tool: async (_request, input) => input.tool === 'search_web'
    ? { results: [{ url: 'https://offline.example/reference' }] }
    : { url: 'https://offline.example/reference', text: 'Synthetic offline page fixture', title: 'Fixture', fetchedAt: '2026-11-13T00:00:00Z' } }, models: { text: async (_model, prompt) => {
    const role = prompt.match(/本次只编写 (\w+)，/)?.[1];
    if (!role) throw Error('Unexpected model request');
    return JSON.stringify({ [role]: controls[role] });
  } } });
  runners.push(runner);
  for (const expected of [1, 1]) {
    await runner.resume(id); await runner.whenIdle(id);
    expect(await runner.get(id)).toMatchObject({ status: 'blocked', failure: { kind: 'validation' } });
    const names = (await fs.readdir(path.join(controller.root(id), 'checkpoints'))).filter(name => name.startsWith('control-role-guard-'));
    expect(names).toHaveLength(2);
    for (const name of names) expect((await read(path.join(controller.root(id), 'checkpoints', name))).calls).toBe(expected);
    const rejected=(await fs.readdir(path.join(controller.root(id),'inputs'))).filter(name=>name.startsWith('rejected-controls-'));
    expect(rejected).toHaveLength(1);
    expect((await read(path.join(controller.root(id),'inputs',rejected[0]))).resolution.automaticRegeneration).toBe(false);
  }
}, 60000);

it('preserves source controls on binder rejection and resumes without new inference', async () => {
  const profile = await directory(), controller = createMaxController(profile), id = 'source-guard-integration';
  const { controls } = await fixture(controller, id);
  await controller.command(id, 'bind-bundle', { policy: controls.policy });
  const command = controller.command;
  controller.command = async (run, action, value, options) => {
    if (action === 'bind-bundle' && value?.product_master) throw Error('Synthetic source binder rejection');
    return command(run, action, value, options);
  };
  await atomic(path.join(controller.root(id), 'studio-job.json'), { id, projectId: 'test-project', status: 'paused', createdAt: new Date().toISOString(), input: { id: 'test-project', assets: [], documents: [] }, models: [model], settings: { analysisModelId: model.id }, prompt: '制作两张 128×128 PNG 测试图', evidence: 'stable supplied evidence', evidenceImages: [], optionsSource: { type: 'user_message', reference: 'test', quote: '确认选项' } });
  const runner = createSkillRunner({ profile, controller, registry: {}, materials: {}, models: { text: async (_model, prompt) => {
    const records = JSON.parse(prompt.match(/本包来源记录JSON:(.*)\n来源记录结束。/)[1]);
    const source = records.find(row => row.kind === 'user_request');
    const sourcePath = prompt.match(/source.path 写 (inputs\/evidence\/\w+\.json)/)[1];
    return JSON.stringify({ product_master: controls.product_master, copy_master: controls.copy_master,
      requirements: { ...controls.requirements, requirements: [{ ...controls.requirements.requirements[0], source: { path: sourcePath, locator: source.id, quote: source.text } }] },
      _coverage: records.map(row => ({ source_id: row.id, record_ids: row.id === source.id ? ['R1'] : [], reason: 'Synthetic source coverage' })), _page: { complete: true, next: '' } });
  } } });
  runners.push(runner);
  for (const expected of [1, 1]) {
    await runner.resume(id); await runner.whenIdle(id);
    const run = await runner.get(id);
    expect(run, run.error).toMatchObject({ status: 'blocked', failure: { kind: 'validation' } });
    const names = (await fs.readdir(path.join(controller.root(id), 'checkpoints'))).filter(name => name.startsWith('source-control-guard-'));
    expect(names).toHaveLength(1);
    expect((await read(path.join(controller.root(id), 'checkpoints', names[0]))).calls).toBe(expected);
  }
}, 60000);
