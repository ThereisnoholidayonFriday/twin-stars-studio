import './offlineOcrFixture.mjs';
import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { createMaterialService } from '../desktop/material-service.cjs';
import { materialVersionBinding, assertMaterialVersionBinding } from '../desktop/material-version-binding.cjs';
import { createSkillRunner } from '../desktop/skill-runner.cjs';
import { atomic, hash, read } from '../desktop/service-storage.cjs';

const roots = [], readers = [], runners = [], releases = [];
afterEach(async () => {
  releases.splice(0).forEach(release => release());
  for (const runner of runners.splice(0)) await runner.shutdown();
  for (const reader of readers.splice(0)) await reader.close();
  for (const root of roots.splice(0)) {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('refresh-binding-')) throw Error('Unsafe cleanup');
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 30000);
async function setup() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'refresh-binding-')); roots.push(profile);
  const input = path.join(profile, 'input'); await fs.mkdir(input);
  await fs.writeFile(path.join(input, 'facts.txt'), 'Approved source content');
  const folders = createFolderReader(profile); readers.push(folders);
  const linked = await folders.grant(input, 'target');
  const materials = createMaterialService(profile, folders);
  return { profile, input, folders, linked, materials };
}

it.each(['changed', 'added', 'removed'])('rejects %s files before any model callback and allows a fresh binding', async change => {
  const h = await setup(), approved = materialVersionBinding(await h.materials.prepare(h.linked.id));
  if (change === 'changed') await fs.writeFile(path.join(h.input, 'facts.txt'), 'Unapproved replacement');
  if (change === 'added') await fs.writeFile(path.join(h.input, 'new.txt'), 'Unapproved added source');
  if (change === 'removed') await fs.unlink(path.join(h.input, 'facts.txt'));
  const latest = await h.materials.prepare(h.linked.id), observe = vi.fn(async item => item.text);
  await expect(h.materials.analyze(h.linked.id, 'model', observe, undefined, undefined, { expectedManifest: approved })).rejects.toMatchObject({ code: 'SOURCE_REFRESH_PREVIEW_STALE' });
  expect(observe).not.toHaveBeenCalled();
  await h.materials.analyze(h.linked.id, 'model', observe, undefined, undefined, { expectedManifest: materialVersionBinding(latest) });
  expect(observe).toHaveBeenCalledTimes(latest.files.length);
});

it('ignores timestamp changes but binds parsed content, and leaves old unbound tasks compatible', async () => {
  const h = await setup(), manifest = await h.materials.prepare(h.linked.id), binding = materialVersionBinding(manifest);
  expect(() => assertMaterialVersionBinding({ ...manifest, updatedAt: 'a later scan' }, binding)).not.toThrow();
  expect(() => assertMaterialVersionBinding({ ...manifest, files: manifest.files.map(file => ({ ...file, cacheSha256: 'different-content' })) }, binding)).toThrow('重新预览');
  await fs.writeFile(path.join(h.input, 'facts.txt'), 'A normal new task can read current content');
  const observe = vi.fn(async item => item.text);
  expect((await h.materials.analyze(h.linked.id, 'legacy-model', observe)).complete).toBe(true);
  expect(observe).toHaveBeenCalledTimes(1);
});

async function runnerFixture() {
  const h = await setup(), runRoot = run => path.join(h.profile, 'skill-runs', run);
  const controller = { root: runRoot, snapshot: async () => ({ state: { state: 'initialized', attempts: [], approvals: {}, selected_candidates: {}, reviews: {} }, controls: {} }),
    write: async (run, file, value) => { const target = path.join(runRoot(run), file); await atomic(target, value); return { path: file, sha256: hash(await fs.readFile(target)) }; } };
  const model = { id: 'offline', modelId: 'synthetic', capabilities: ['text', 'vision'] }, settings = { analysisModelId: model.id, visionModelId: model.id };
  let release, entered;
  const gate = new Promise(done => { release = done; releases.push(done); }), started = new Promise(done => { entered = done; });
  const calls = [];
  const models = { summarize: async () => 'Synthetic supplied material summary', text: async (_model, prompt) => {
    calls.push(prompt);
    if (prompt.includes('block scheduler')) { entered(); await gate; }
    if (prompt.startsWith('仅根据资料读取等级')) return JSON.stringify({ document_grades: [], document_grade_gap: 'missing', brief_defaults: { questions: [] } });
    return 'Synthetic source observation';
  } };
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer();
  const project = { id: 'target', linkedFolders: [h.linked], assets: [{ id: 'product', name: 'product.png', origin: 'import', url: 'data:image/png;base64,' + png.toString('base64') }], documents: [] };
  for (const [id, input] of [['target', project], ['blocker', { id: 'blocker', documents: [{ id: 'doc', name: 'block.txt', content: 'block scheduler' }], assets: [] }]]) await atomic(path.join(runRoot(id), 'studio-job.json'), { id, projectId: id, input, models: [model], settings, prompt: 'Read supplied materials', status: 'paused', createdAt: '2026-11-13T00:00:00Z' });
  const runner = createSkillRunner({ profile: h.profile, controller, materials: h.materials, models, registry: {}, maxConcurrentRuns: 1 }); runners.push(runner);
  return { ...h, runner, runRoot, project, model, settings, release, started, calls };
}

it('blocks a confirmed refresh after its scheduler wait when another task updates the manifest; a new preview can replace it', async () => {
  const h = await runnerFixture();
  const preview = await h.runner.previewInputs('target', h.project, [h.model], h.settings);
  expect(preview.binding.nextFolders).toHaveLength(1);
  await h.runner.resume('blocker'); await h.started;
  await h.runner.refreshInputs('target', h.project, [h.model], h.settings, preview.version);
  const queued = await read(path.join(h.runRoot('target'), 'studio-job.json'));
  expect(queued.refreshInputBinding).toEqual(JSON.parse(JSON.stringify({ previewVersion: preview.version, nextFiles: preview.binding.nextFiles, nextFolders: preview.binding.nextFolders })));
  await fs.writeFile(path.join(h.input, 'facts.txt'), 'A later, unapproved file version');
  await h.materials.prepare(h.linked.id); // Another task's local parse, no model involved.
  h.release(); await h.runner.whenIdle('blocker');
  const before = h.calls.length;
  await h.runner.whenIdle('target');
  expect(await h.runner.get('target')).toMatchObject({ status: 'blocked', failure: { code: 'SOURCE_REFRESH_PREVIEW_STALE', recovery: 'refresh-inputs' } });
  expect(h.calls).toHaveLength(before);
  const next = await h.runner.previewInputs('target', h.project, [h.model], h.settings);
  expect(next.version).not.toBe(preview.version);
  await h.runner.refreshInputs('target', h.project, [h.model], h.settings, next.version); await h.runner.whenIdle('target');
  const result = await h.runner.get('target');
  expect(result, result.error).toMatchObject({ status: 'waiting', waiting: { kind: 'options' } });
  expect(h.calls.some(prompt => prompt.includes('A later, unapproved file version'))).toBe(true);
  expect((await read(path.join(h.runRoot('target'), 'studio-job.json'))).refreshInputBinding).toBeUndefined();
}, 30000);

it('rejects a manifest change between approved analysis and evidence staging', async () => {
  const h = await runnerFixture(), analyze = h.materials.analyze;
  h.materials.analyze = async (...args) => {
    const result = await analyze(...args);
    await fs.writeFile(path.join(h.input, 'facts.txt'), 'Changed after the approved observation');
    await h.materials.prepare(h.linked.id);
    return result;
  };
  const preview = await h.runner.previewInputs('target', h.project, [h.model], h.settings);
  await h.runner.refreshInputs('target', h.project, [h.model], h.settings, preview.version); await h.runner.whenIdle('target');
  expect(await h.runner.get('target')).toMatchObject({ status: 'blocked', failure: { code: 'SOURCE_REFRESH_PREVIEW_STALE' } });
  expect(h.calls).toHaveLength(1); // Only the previously approved source was observed.
  expect(h.calls[0]).toContain('Approved source content');
  expect(await read(path.join(h.runRoot('target'), 'inputs/source-texts.json'))).toBeNull();
}, 30000);
