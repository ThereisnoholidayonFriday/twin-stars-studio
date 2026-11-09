import { it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomic, read, hash, pendingWrites, retryPending } from '../desktop/service-storage.cjs';
import { createCallLedger } from '../desktop/call-ledger.cjs';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { assetProgress } from '../desktop/asset-progress.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { runFailure } from '../desktop/run-failure.cjs';
const dirs = [];
afterEach(async () => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
async function setup(text) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'run-save-')); dirs.push(profile);
  const runId = 'reliable-run';
  const root = runId => path.join(profile, 'skill-runs', runId);
  const controller = {
    root,
    command: async (_runId, command) => { if (command !== 'init') throw new Error('Unexpected fixture command'); },
    snapshot: async () => ({ state: { state: 'initialized', attempts: [], approvals: {}, selected_candidates: {}, reviews: {} }, controls: {} }),
    write: async (runId, file, value) => { await atomic(path.join(root(runId), file), value); return { path: file, sha256: hash(value) }; },
  };
  const options = { profile, controller, registry: { content: async () => ({}) }, materials: {}, models: { text, summarize: async () => { throw new Error('Synthetic end of intake test'); } } };
  const runner = createSkillRunner(options);
  const model = { id: 'test', modelId: 'fixture', baseUrl: 'https://example.invalid', capabilities: ['text'] };
  const input = { coordinator: true, project: { id: 'project', skillRunId: runId, assets: [], documents: [{ id: 'brief', name: 'brief.txt', content: 'Make one product picture.', status: 'parsed' }] }, models: [model], settings: { analysisModelId: 'test' }, prompt: 'Read supplied text' };
  return { profile, controller, runId, runner, input, options };
}
it.each(['checkpoint', 'progress'])('retains %s after commit failure and retries only saving before explicit continuation', async mode => {
  const text = vi.fn(async () => 'Source-bound fixture observation');
  const { controller, runId, runner, input, options } = await setup(text);
  const rename = fs.rename.bind(fs);
  const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if ((mode === 'checkpoint' && String(to).includes(path.sep + 'checkpoints' + path.sep)) || (mode === 'progress' && String(to).endsWith('studio-progress.json'))) {
      const value = JSON.parse(await fs.readFile(from, 'utf8'));
      if (mode === 'checkpoint' ? value.complete === true : value.model?.stage === 'complete') throw Object.assign(new Error('Synthetic commit lock'), { code: 'EPERM' });
    }
    return rename(from, to);
  });
  await runner.start(input); await runner.whenIdle(runId).catch(() => {});
  const failed = await runner.get(runId);
  expect(failed.failure.kind).toBe('storage'); expect(failed.storage.state).toBe('failed'); expect(failed.storage.pendingWrites).toBe(1);
  expect(failed.activity?.completedCalls || 0).toBe(0); expect(text).toHaveBeenCalledTimes(1);
  await expect(runner.resume(runId)).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  const before = await fs.readFile(path.join(controller.root(runId), 'studio-job.json'), 'utf8');
  await expect(runner.refreshInputs(runId, input.project, input.models, input.settings)).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  await expect(runner.control(runId, 'revise', { request: 'Changed prompt' })).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  await expect(runner.confirm(runId, {})).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  await expect(runner.sourceDelivery(runId, 'missing', 'missing', 1)).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  expect(await fs.readFile(path.join(controller.root(runId), 'studio-job.json'), 'utf8')).toBe(before);
  spy.mockRestore();
  // A new runner represents restart; the pending result must be found on disk.
  const restarted = createSkillRunner(options);
  expect((await restarted.get(runId)).storage.state).toBe('failed');
  const restored = await restarted.retrySave(runId);
  expect(restored.storage.state).toBe('committed'); expect(restored.status).toBe('paused'); expect(text).toHaveBeenCalledTimes(1);
  await restarted.resume(runId); await restarted.whenIdle(runId);
  expect(text).toHaveBeenCalledTimes(1);
  expect((await restarted.get(runId)).error).toContain('Synthetic end');
  expect(await fs.readdir(controller.root(runId))).not.toContain('studio-job.json.pending-write.json');
}, 30000);
it('keeps an unknown text request across resume and restart until explicit matching acknowledgement', async () => {
  const text = vi.fn().mockRejectedValueOnce(Object.assign(new Error('HTTP 524'), { httpStatus: 524, category: 'provider_timeout' })).mockResolvedValue('Observation');
  const { runId, runner, input, options } = await setup(text);
  await runner.start(input); await runner.whenIdle(runId);
  const failure = (await runner.get(runId)).failure;
  expect(failure).toMatchObject({ kind: 'model_unknown', httpStatus: 524, recovery: 'review-request' }); expect(failure.requestId).toBeTruthy();
  const restarted = createSkillRunner(options);
  await expect(restarted.refreshInputs(runId, { ...input.project, name: 'Changed input' }, input.models, input.settings)).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' });
  await expect(restarted.control(runId, 'revise', { request: 'Changed prompt' })).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' });
  await expect(restarted.confirm(runId, {})).rejects.toMatchObject({ code: 'TEXT_RESULT_UNKNOWN' });
  await restarted.resume(runId); await restarted.whenIdle(runId); expect(text).toHaveBeenCalledTimes(1);
  await expect(restarted.control(runId, 'retry-text-request', { requestId: 'stale', confirmed: true })).rejects.toThrow('明确确认');
  await restarted.control(runId, 'retry-text-request', { requestId: failure.requestId, confirmed: true }); await restarted.whenIdle(runId);
  expect(text).toHaveBeenCalledTimes(2);
}, 30000);
it('rechecks storage after ENOSPC without claiming a lost response was restored or resubmitting it', async () => {
  const open = fs.open.bind(fs);
  let failed = false;
  const text = vi.fn(async () => {
    vi.spyOn(fs, 'open').mockImplementation(async (file, ...args) => {
      if (!failed && String(file).includes(path.sep + 'checkpoints' + path.sep) && String(file).endsWith('.tmp')) { failed = true; throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); }
      return open(file, ...args);
    });
    return 'Response that could not be persisted';
  });
  const { runId, runner, input } = await setup(text);
  await runner.start(input); await runner.whenIdle(runId);
  expect((await runner.get(runId)).storage).toMatchObject({ state: 'failed', recoverable: false, pendingWrites: 0 });
  await expect(runner.resume(runId)).rejects.toMatchObject({ code: 'STORAGE_UNCHECKED' });
  const rename = fs.rename.bind(fs), spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(from).includes('.storage-check-')) throw Object.assign(Error('still denied'), { code: 'EPERM' });
    return rename(from, to);
  });
  await expect(runner.retrySave(runId)).rejects.toMatchObject({ category: 'storage', code: 'EPERM' });
  expect((await runner.get(runId)).storage.state).toBe('failed'); spy.mockRestore();
  const checked = await runner.retrySave(runId);
  expect(checked.status).toBe('paused'); expect(checked.label).toContain('未保存结果未恢复'); expect(checked.storage.state).toBe('committed');
  expect(text).toHaveBeenCalledTimes(1);
  await runner.resume(runId); await runner.whenIdle(runId);
  expect((await runner.get(runId)).failure.kind).toBe('model_unknown'); expect(text).toHaveBeenCalledTimes(1);
});
it('distinguishes an absent folder grant from OS read access failure', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'scope-read-')); dirs.push(profile);
  const folders = createFolderReader(profile), materials = createMaterialService(profile, folders);
  await expect(materials.preflight('missing', 'project')).rejects.toMatchObject({ code: 'FOLDER_NOT_GRANTED', category: 'authorization' });
  const grant = await folders.grant(profile, 'project');
  const spy = vi.spyOn(fs, 'opendir').mockRejectedValue(Object.assign(Error('denied'), { code: 'EACCES' }));
  await expect(materials.preflight(grant.id, 'project')).rejects.toMatchObject({ code: 'EACCES', category: 'parse' });
  spy.mockRestore(); await folders.close();
});
it('keeps validation and storage failures separate from model errors', () => {
  expect(runFailure(new SyntaxError('invalid JSON')).kind).toBe('validation');
  expect(runFailure({ category: 'storage', code: 'EPERM', message: 'commit failed' }).kind).toBe('storage');
  expect(runFailure({ httpStatus: 401, category: 'authentication', message: 'unauthorized service' }).kind).toBe('model');
});
it('recovers the main-process text receipt after a lost worker reply without another request', async () => {
  let ledger;
  const text = vi.fn(async (...args) => {
    await ledger.completeText(args[7], 'Durable provider response');
    throw Object.assign(new Error('Worker reply lost'), { code: 'AGENT_DISCONNECTED' });
  });
  const { profile, runId, runner, input } = await setup(text); ledger = createCallLedger(profile);
  await runner.start(input); await runner.whenIdle(runId);
  expect((await runner.get(runId)).failure.kind).toBe('model_unknown');
  await runner.resume(runId); await runner.whenIdle(runId);
  expect(text).toHaveBeenCalledTimes(1);
  const notes = await read(path.join(profile, 'skill-runs', runId, 'inputs', 'reading-notes.json'));
  expect(notes.notes.some(row => row.note === 'Durable provider response')).toBe(true);
});
it('blocks shared material analysis while a successful note is pending, then reuses it after save recovery', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'material-save-')); dirs.push(profile);
  const source = path.join(profile, 'source'); await fs.mkdir(source); await fs.writeFile(path.join(source, 'text.txt'), 'x'.repeat(12001));
  const folders = createFolderReader(profile), grant = await folders.grant(source, 'project');
  const material = createMaterialService(profile, folders), analyze = vi.fn(async item => item.text);
  const rename = fs.rename.bind(fs);
  const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (path.basename(to).startsWith('notes-')) throw Object.assign(Error('lock'), { code: 'EPERM' });
    return rename(from, to);
  });
  const failed = await material.analyze(grant.id, 'model', analyze);
  expect(failed.analysisStopped.category).toBe('storage'); expect(analyze).toHaveBeenCalledTimes(1);
  spy.mockRestore();
  await expect(material.analyze(grant.id, 'model', analyze)).rejects.toMatchObject({ code: 'SAVE_PENDING' });
  expect(analyze).toHaveBeenCalledTimes(1);
  for (const row of await pendingWrites(path.join(profile, 'material-tasks'))) await retryPending(row.file);
  expect((await material.analyze(grant.id, 'model', analyze)).complete).toBe(true);
  expect(analyze).toHaveBeenCalledTimes(2); await folders.close();
});
it('projects only source-bound asset details and distinguishes stale review from the current image', () => {
  const asset = { asset_id: 'a', logical_asset_id: 'l', requirement_ids: ['r1'], visible_copy_ids: ['c1'] };
  const snapshot = { controls: { plan: { assets: [asset] }, requirements: { requirements: [{ requirement_id: 'r1', text: 'Exact requirement', source: { locator: 'A1' } }, { requirement_id: 'r2' }] }, copy_master: { entries: [{ copy_id: 'c1', text: 'Exact copy' }] }, prompt_package: { assets: [{ asset_id: 'a', prompt_zh: 'Complete prompt', prompt_sha256: 'p' }] } }, state: { approvals: {}, selected_candidates: { a: 'v2' }, attempts: [{ attempt_id: 'v2', logical_asset_id: 'l', producer_id: 'creator', image: { sha256: 'new' } }], reviews: { a: { attempt_id: 'v1', reviewer_id: 'reviewer', passed: true, image: { sha256: 'old' } } } } };
  const row = assetProgress(snapshot)[0];
  expect(row.details.requirements).toHaveLength(1); expect(row.details.copies[0].text).toBe('Exact copy');
  expect(row.details.prompt.text).toBe('Complete prompt'); expect(row.details.review.current).toBe(false); expect(row.reviewed).toBe(false);
});
it('retains a returned text response when its main-process call ledger commit fails', async () => {
  const h = await setup(async () => 'unused'), ledger = createCallLedger(h.profile);
  const forward = vi.fn(async () => ({ ok: true, text: 'Provider receipt survived ledger failure' }));
  const provider = createStudioModels({ list: async () => [] }, forward, ledger);
  const runner = createSkillRunner({ ...h.options, models: { ...provider, summarize: h.options.models.summarize } });
  const rename = fs.rename.bind(fs);
  const spy = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(to).includes(path.sep + 'call-ledger' + path.sep) && JSON.parse(await fs.readFile(from, 'utf8')).status === 'completed') throw Object.assign(Error('ledger locked'), { code: 'EPERM' });
    return rename(from, to);
  });
  await runner.start(h.input); await runner.whenIdle(h.runId);
  expect((await runner.get(h.runId)).storage.pendingWrites).toBe(1); expect(forward).toHaveBeenCalledTimes(1);
  spy.mockRestore(); await runner.retrySave(h.runId);
  await runner.resume(h.runId); await runner.whenIdle(h.runId);
  expect(forward).toHaveBeenCalledTimes(1);
  const notes = await read(path.join(h.controller.root(h.runId), 'inputs/reading-notes.json'));
  expect(notes.notes.some(row => row.note === 'Provider receipt survived ledger failure')).toBe(true);
});
