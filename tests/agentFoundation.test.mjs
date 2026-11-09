import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createRunScheduler } from '../desktop/run-scheduler.cjs';
import { createRunEvents } from '../desktop/run-events.cjs';
import { createCapabilityAudit } from '../desktop/capability-audit.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { createControlJournal } from '../desktop/control-journal.cjs';
import { atomic, read, hash } from '../desktop/service-storage.cjs';

const directories = [];
async function temporary() { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-foundation-')); directories.push(dir); return dir; }
afterEach(async () => { for (const dir of directories.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

it('bounds concurrent jobs, deduplicates active jobs, and removes paused queued work', async () => {
  const scheduler = createRunScheduler({ concurrency: 1 }), gate = deferred(), started = deferred();
  const calls = [];
  const first = scheduler.enqueue('a', async () => { calls.push('a'); started.resolve(); await gate.promise; });
  const duplicate = scheduler.enqueue('a', () => { throw new Error('duplicate'); });
  const cancelled = scheduler.enqueue('b', () => calls.push('b'));
  const third = scheduler.enqueue('c', () => calls.push('c'));
  await started.promise;
  expect(first).toBe(duplicate); expect(scheduler.position('c')).toBe(2);
  expect(scheduler.cancelQueued('b')).toBe(true);
  expect(scheduler.cancelQueued('a')).toBe(false);
  gate.resolve(); await Promise.all([first, cancelled, third]); expect(calls).toEqual(['a', 'c']);
});

it('replays ordered events after restart without recording sensitive extra fields', async () => {
  const dir = await temporary(), root = run => path.join(dir, run), events = createRunEvents(root);
  await Promise.all([events.append('r', 'run.state', { status: 'queued', token: 'secret', prompt: 'private' }), events.append('r', 'run.state', { status: 'running' })]);
  const restarted = createRunEvents(root);
  await restarted.append('r', 'run.state', { status: 'paused' });
  const first = await restarted.list('r', 0, 2), next = await restarted.list('r', first.cursor);
  expect(first.events.map(event => event.sequence)).toEqual([1, 2]); expect(first.hasMore).toBe(true);
  expect(next.events[0].status).toBe('paused'); expect(next.hasMore).toBe(false);
  expect(JSON.stringify(first)).not.toMatch(/secret|private/);
  await expect(restarted.list('r', -1)).rejects.toThrow();
});

it('reports failed local checks independently and never promotes model configuration to verified capability', async () => {
  const profile = await temporary(); let calls = 0;
  const audit = createCapabilityAudit({ profile, credentials: { list: async () => [{ id: 'm', baseUrl: 'https://example.invalid', key: 'never-persist-this' }] }, probes: {
    package: async () => { calls++; return 'fixture manifest'; }, python: async () => 'fixture python',
    ocr: async () => { throw new Error('fixture OCR failure'); }, documents: async () => 'fixture document',
  } });
  const input = { project: { participantModelIds: ['m'] }, models: [{ id: 'm', baseUrl: 'https://example.invalid', modelId: 'fixture', category: 'reasoning', capabilities: ['text', 'vision'] }] };
  const [report] = await Promise.all([audit.check(input), audit.check(input)]);
  expect(calls).toBe(1); expect(report.localPassed).toBe(false);
  expect(report.checks.find(check => check.id === 'ocr').status).toBe('failed');
  expect(report.project.find(check => check.id === 'analysisModelId').status).toBe('configured');
  expect(report.project.find(check => check.id === 'imageModelId').status).toBe('missing');
  expect(report.project.at(-1).status).toBe('pending');
  expect(await fs.readFile(path.join(profile, 'diagnostics/agent-local.json'), 'utf8')).not.toMatch(/never-persist|example.invalid/);
});

it('returns committed control results for the same operation and refuses ambiguous or changed replays', async () => {
  const dir = await temporary(), journal = createControlJournal(run => path.join(dir, run));
  const operation = { operationId: 'op', action: 'reserve-attempt', params: { asset: 'a' }, revision: 4 };
  let calls = 0;
  expect(await journal.execute('r', operation, async () => { calls++; return { attempt_id: 'att' }; })).toEqual({ attempt_id: 'att' });
  const restarted = createControlJournal(run => path.join(dir, run));
  expect(await restarted.execute('r', operation, () => { calls++; })).toEqual({ attempt_id: 'att' });
  expect(calls).toBe(1);
  await expect(restarted.execute('r', { ...operation, params: { asset: 'b' } }, () => {})).rejects.toThrow('不同');
  const interrupted = { ...operation, operationId: 'crash' };
  await expect(restarted.execute('r', interrupted, () => { throw new Error('child response lost'); })).rejects.toThrow('lost');
  await expect(restarted.execute('r', interrupted, () => { calls++; })).rejects.toThrow('不会重复执行');
  expect(calls).toBe(1);
});

it('lets a failed queued job release its slot for the next project', async () => {
  const scheduler = createRunScheduler({ concurrency: 1 });
  const failure = scheduler.enqueue('bad', () => { throw new Error('fixture failed'); });
  const success = scheduler.enqueue('good', () => 'done');
  await expect(failure).rejects.toThrow('fixture'); await expect(success).resolves.toBe('done');
});

async function harness({ job = {}, attempts = [], snapshotGate } = {}) {
  const profile = await temporary(), root = run => path.join(profile, 'skill-runs', run);
  const state = { state: 'sample_active', approvals: {}, attempts, selected_candidates: {}, reviews: {}, set_reviews: {} };
  const asset = { asset_id: 'a', logical_asset_id: 'a', width: 16, height: 16, format: 'png', output_contract_id: 'small' };
  const controls = { policy: {}, plan: { assets: [asset] } }, commands = [];
  const controller = {
    root,
    read: (run, file) => read(path.join(root(run), file)),
    snapshot: async () => { if (snapshotGate) await snapshotGate(); return { state, controls }; },
    write: async (run, file, value) => { const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value)); await fs.mkdir(path.dirname(path.join(root(run), file)), { recursive: true }); await fs.writeFile(path.join(root(run), file), bytes); return { path: file, sha256: hash(bytes) }; },
    command: async (run, action, payload, params) => {
      commands.push({ action, payload });
      if (action === 'record-attempt') {
        const attempt = state.attempts.find(a => a.attempt_id === params.attemptId); Object.assign(attempt, payload);
        if (payload.status === 'candidate') { attempt.image = { path: payload.image_path, sha256: hash(await fs.readFile(path.join(root(run), payload.image_path))) }; state.selected_candidates[attempt.asset_id] = attempt.attempt_id; }
      } else if (action !== 'bind-bundle') throw new Error('Unexpected command: ' + action);
    },
  };
  const config = { id: 'model', modelId: 'fixture', baseUrl: 'https://example.invalid', capabilities: ['text', 'vision', 'edit', 'image'] };
  let imageCalls = 0, queryCalls = 0;
  const models = { call: async (_m, action) => { if (action === 'image') imageCalls++; return { ok: true }; }, query: async () => { queryCalls++; return { status: 'failed', taskId: 'paid-1', raw: { fixture: true } }; } };
  const initial = { id: 'r', projectId: 'p', status: 'running', createdAt: '2026-11-06', input: {}, settings: { generation_route: 'model_api', imageModelId: 'model' }, models: [config], evidence: 'retained evidence', ...job };
  await atomic(path.join(root('r'), 'studio-job.json'), initial);
  const runner = createSkillRunner({ profile, controller, models, registry: {}, materials: {}, web: {}, lovart: {}, maxConcurrentRuns: 1 });
  return { profile, runner, controller, commands, state, models, readJob: () => read(path.join(root('r'), 'studio-job.json')), counts: () => ({ imageCalls, queryCalls }) };
}
const reserved = () => [{ attempt_id: 'att', asset_id: 'a', logical_asset_id: 'a', status: 'reserved', engine: 'studio_model_api', producer_id: 'studio-producer' }];

it('resumes interrupted input refresh instead of advancing with stale memory and evidence', async () => {
  const h = await harness({ job: { pendingInputRefresh: true, input: { id: 'p', assets: [], documents: [] }, settings: { analysisModelId: 'model', imageModelId: 'model' } } });
  let reads = 0;
  h.models.summarize = async () => 'current input';
  h.models.text = async () => { reads++; throw new Error('Synthetic refresh interruption'); };
  await h.runner.recover(); await h.runner.whenIdle('r');
  const job = await h.readJob(); expect(reads).toBe(1);
  expect(job.evidence).toBeNull(); expect(job.pendingInputRefresh).toBe(true); expect(job.waiting).toBeNull();
  expect(job.error).toContain('Synthetic refresh interruption');
  expect(h.counts().imageCalls).toBe(0);
});

it('recovers an orphan reservation conservatively and isolates a corrupt job during startup', async () => {
  const h = await harness({ attempts: reserved() });
  await fs.mkdir(h.controller.root('corrupt'), { recursive: true });
  await fs.writeFile(path.join(h.controller.root('corrupt'), 'studio-job.json'), '{broken');
  const recovery = await h.runner.recover(); await h.runner.whenIdle('r');
  expect(recovery.recovered).toEqual(['r']); expect(recovery.issues).toEqual([{ id: 'corrupt', reasonCode: 'invalid_run_record' }]);
  const job = await h.readJob(); expect(job.status).toBe('blocked'); expect(job.inFlight.attemptId).toBe('att');
  expect(job.error).toContain('不会重新提交'); expect(h.counts()).toEqual({ imageCalls: 0, queryCalls: 0 });
  expect(h.state.attempts[0].status).toBe('reserved');
});

it('accounts for a crash after reservation but before dispatch without refunding its budget', async () => {
  const h = await harness({ attempts: reserved(), job: { dispatchIntent: { phase: 'reserving', assetId: 'a', callId: 'call' } } });
  await h.runner.recover(); await h.runner.whenIdle('r');
  expect(h.state.attempts).toHaveLength(1); expect(h.state.attempts[0].status).toBe('not_started');
  expect(h.commands[0].payload.tool_run_id).toBeUndefined();
  expect((await h.readJob()).waiting.kind).toBe('options'); expect(h.counts().imageCalls).toBe(0);
});

it('queries a known task after restart without sending a new image request', async () => {
  const h = await harness({ attempts: reserved(), job: { inFlight: { attemptId: 'att', taskId: 'paid-1', phase: 'submitting' } } });
  await h.runner.recover(); await h.runner.whenIdle('r');
  expect(h.counts()).toEqual({ imageCalls: 0, queryCalls: 1 }); expect(h.state.attempts[0].status).toBe('failed');
});

it('recovers a matching main-process receipt and ignores a receipt for another dispatch', async () => {
  for (const matches of [true, false]) {
    const h = await harness({ attempts: reserved(), job: { inFlight: { attemptId: 'att', callId: 'current', phase: 'submitting' } } });
    await h.controller.write('r', 'provider/att-transport.json', { attemptId: 'att', callId: matches ? 'current' : 'old', taskId: 'paid-1' });
    await h.runner.recover(); await h.runner.whenIdle('r');
    expect(h.counts()).toEqual({ imageCalls: 0, queryCalls: matches ? 1 : 0 });
    expect(h.state.attempts[0].status).toBe(matches ? 'failed' : 'reserved');
  }
});

it('uses a saved provider result when the process died before saving its path', async () => {
  const h = await harness({ attempts: reserved(), job: { inFlight: { attemptId: 'att', phase: 'submitting' } } });
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#0066cc' } }).png().toBuffer();
  await h.controller.write('r', 'provider/att.json', { images: ['data:image/png;base64,' + png.toString('base64')] });
  await h.runner.recover(); await h.runner.whenIdle('r');
  expect(h.state.attempts[0].status).toBe('candidate'); expect(h.counts()).toEqual({ imageCalls: 0, queryCalls: 0 });
  expect((await h.readJob()).inFlight).toBeNull();
});

it('does not recover paused, cancelled, completed, or waiting runs', async () => {
  for (const status of ['paused', 'cancelled', 'complete', 'waiting']) {
    const h = await harness({ job: { status, ...(status === 'waiting' ? { waiting: { kind: 'options', version: 'v' } } : {}) } });
    expect((await h.runner.recover()).recovered).toEqual([]); expect((await h.readJob()).status).toBe(status);
  }
});

it('preserves a pause while an old in-memory execution completes a checkpoint', async () => {
  const entered = deferred(), release = deferred(); let first = true;
  const h = await harness({ snapshotGate: async () => { if (first) { first = false; entered.resolve(); await release.promise; } } });
  await h.runner.recover(); await entered.promise;
  await h.runner.pause('r'); release.resolve(); await h.runner.whenIdle('r');
  expect((await h.readJob()).status).toBe('paused');
  const restarted = createSkillRunner({ profile: h.profile, controller: h.controller, models: {}, registry: {} });
  expect((await restarted.recover()).recovered).toEqual([]);
});

it('keeps waiting projects on disk and can pause a queued project before any work starts', async () => {
  const entered = deferred(), release = deferred(); let first = true;
  const h = await harness({ snapshotGate: async () => { if (first) { first = false; entered.resolve(); await release.promise; } } });
  const second = { ...await h.readJob(), id: 'r2', projectId: 'p2', status: 'queued' };
  await atomic(path.join(h.controller.root('r2'), 'studio-job.json'), second);
  await h.runner.recover(); await entered.promise;
  expect((await h.runner.get('r2')).queuePosition).toBe(1);
  await h.runner.pause('r2'); release.resolve();
  await Promise.all([h.runner.whenIdle('r'), h.runner.whenIdle('r2')]);
  expect((await h.runner.get('r2')).status).toBe('paused');
  expect((await h.runner.get('r')).waiting.kind).toBe('options');
  expect(h.counts().imageCalls).toBe(0);
});

it('keeps repeated cancellation terminal while the old worker finishes', async () => {
  const entered = deferred(), release = deferred(); let first = true;
  const h = await harness({ snapshotGate: async () => { if (first) { first = false; entered.resolve(); await release.promise; } } });
  await h.runner.recover(); await entered.promise;
  await h.runner.cancel('r'); await h.runner.cancel('r'); await h.runner.pause('r');
  release.resolve(); await h.runner.whenIdle('r');
  expect((await h.readJob()).status).toBe('cancelled');
});

it('recognizes canonical completion after a crash before saving the Studio job', async () => {
  const h = await harness(); h.state.state = 'complete';
  await h.runner.recover(); await h.runner.whenIdle('r');
  expect((await h.readJob()).status).toBe('complete'); expect((await h.readJob()).waiting).toBeNull();
  expect(h.commands).toHaveLength(0);
});
