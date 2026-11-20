import './offlineOcrFixture.mjs';
import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createFolderReader } from '../desktop/folder-reader.cjs';
import { materialObservationKey } from '../desktop/material-service.cjs';
import { createStudioServices } from '../desktop/studio-services.cjs';
import { atomic, hash } from '../desktop/service-storage.cjs';

const model = { id: 'astra', modelId: 'same-analysis-model', baseUrl: 'https://example.invalid/v1', protocol: 'openai', capabilities: ['text', 'vision'], maxOutputTokens: 8192, concurrency: 1 };
const directories = [], sessions = [];
afterEach(async () => {
  for (const session of sessions.splice(0)) { await session.services.close(); await session.folders.close(); }
  for (const directory of directories.splice(0)) await fs.rm(directory, { recursive: true, force: true });
});
async function fixture(files = { 'brief.txt': '产品宽度 1600 毫米。' }) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-observation-cache-'));
  directories.push(profile);
  const directory = path.join(profile, 'materials'); await fs.mkdir(directory);
  for (const [name, contents] of Object.entries(files)) await fs.writeFile(path.join(directory, name), contents);
  const folders = createFolderReader(profile), linked = await folders.grant(directory, 'p');
  let captured;
  const services = createStudioServices({ profile, folders, credentials: { list: async () => [] }, notify: () => {}, web: {}, runnerFactory: dependencies => {
    captured = dependencies;
    return { shutdown: async () => {} };
  } });
  const requests = [], summaries = [];
  captured.models.text = async (config, prompt, images = []) => {
    requests.push({ config, prompt, images });
    return prompt.startsWith('用户问题：') ? '当前问题的独立回答' : '通用资料事实';
  };
  captured.models.summarize = async (_config, notes) => { summaries.push(notes); return JSON.stringify(notes); };
  const session = { services, folders }; sessions.push(session);
  const chat = (id, extra = {}) => services.call('chat', { id, prompt: `本次问题-${id}`, model, models: [model], folders: [linked], settings: { webMode: 'off' }, ...extra });
  const cacheFile = key => path.join(profile, 'material-tasks', linked.id, 'notes-' + hash(key) + '.json');
  return { profile, directory, linked, folders, services, models: captured.models, requests, summaries, chat, cacheFile };
}

it('reuses standalone attachments across questions but keeps final answers fresh', async () => {
  const h = await fixture();
  const attachments = { folders: [], documents: [{ name: 'brief.txt', content: '产品宽度 1600 毫米。' }], images: [{ name: 'product.png', materialRole: 'product', source: 'data:image/png;base64,c3ludGhldGlj' }] };
  await h.chat('attachment-one', attachments);
  await h.chat('attachment-two', attachments);
  expect(h.requests.filter(row => !row.prompt.startsWith('用户问题：'))).toHaveLength(2);
  expect(h.requests.filter(row => row.prompt.startsWith('用户问题：'))).toHaveLength(2);
  expect(h.requests[1].prompt).not.toContain('本次问题-');
  await h.chat('attachment-changed', { ...attachments, documents: [{ name: 'brief.txt', content: '产品宽度 1800 毫米。' }] });
  expect(h.requests.filter(row => !row.prompt.startsWith('用户问题：'))).toHaveLength(3);
});

it('honors an explicit vision model even when the leader has vision capability', async () => {
  const h = await fixture(), reader = { ...model, id:'reader', modelId:'reading-model' };
  await h.chat('reader-selection', { folders:[], models:[model,reader], settings:{webMode:'off',visionModelId:reader.id}, images:[{name:'product.png',source:'synthetic-image'}] });
  expect(h.requests.find(row=>row.images.length).config.id).toBe(reader.id);
  expect(h.requests.at(-1).config.id).toBe(model.id);
});

it('reads parsed font metadata locally without inference', async () => {
  const h = await fixture();
  await h.chat('font-metadata', { folders:[], documents:[{name:'Example.otf',content:'字体文件：Example.otf\n字体名称/字重：Example Regular\n仅提取字体元数据，不代表已安装字体或获得商用授权。'}] });
  expect(h.requests).toHaveLength(1);
  expect(h.requests[0].prompt).toContain('Example Regular');
  expect(h.summaries[0][0].note.observer.model).toBe('local-font-metadata');
});

it('keeps the original single-model key while isolating roles, protocols, and custom chat routes', () => {
  const oldRunnerKey = [[model.id, model.baseUrl, model.modelId, model.protocol]];
  expect(materialObservationKey(model, { ...model })).toEqual(oldRunnerKey);
  expect(materialObservationKey({ ...model, capabilities: ['text'] }, undefined)).toEqual(oldRunnerKey);
  expect(materialObservationKey({ ...model, concurrency: 4, maxOutputTokens: 16384 }, model)).toEqual(oldRunnerKey);
  const visual = { ...model, id: 'vision', modelId: 'vision-model' };
  const both = materialObservationKey(model, visual);
  expect(both).not.toEqual(materialObservationKey(visual, model));
  expect(both).not.toEqual(materialObservationKey(model, undefined));
  expect(both).not.toEqual(materialObservationKey(model, { ...visual, protocol: 'responses' }));
  expect(materialObservationKey({ ...model, chatPath: '/custom/chat' }, { ...model, chatPath: '/custom/chat' })).not.toEqual(oldRunnerKey);
  expect(materialObservationKey({ ...model, protocol: 'responses' }, { ...model, protocol: 'responses' })).not.toEqual(oldRunnerKey);
});

it('reuses all 138 original runner observations in chat without rewriting their cache or caching answers', async () => {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#abc' } }).png().toBuffer();
  const h = await fixture({ 'brief.txt': 'x'.repeat(137 * 12000), 'product.png': png });
  const manifest = await h.services.materials.prepare(h.linked.id), notes = {};
  for (const file of manifest.files) for (let index = 0; index < file.fragments; index++) {
    notes[`${file.version}:${index}`] = file.relativePath.endsWith('.png')
      ? { observer: { model: model.modelId, provider: model.baseUrl, role: 'auxiliary_visual_observation' }, observation: '产品图身份事实' }
      : `已完成资料事实 ${index + 1}`;
  }
  expect(Object.keys(notes)).toHaveLength(138);
  const oldKey = [[model.id, model.baseUrl, model.modelId, model.protocol]], file = h.cacheFile(oldKey);
  await atomic(file, notes); const before = await fs.readFile(file, 'utf8');
  expect(await h.chat('one')).toMatchObject({ complete: true, text: '当前问题的独立回答' });
  expect(await h.chat('two')).toMatchObject({ complete: true, text: '当前问题的独立回答' });
  expect(h.requests).toHaveLength(2);
  expect(h.requests.every(row => row.prompt.startsWith('用户问题：'))).toBe(true);
  expect(h.requests[0].prompt).toContain('本次问题-one');
  expect(h.requests[1].prompt).toContain('本次问题-two');
  expect(h.summaries.every(rows => rows.length === 138)).toBe(true);
  expect(h.summaries[0].find(row => row.source === 'product.png [1]')).toMatchObject({ note: { observation: '产品图身份事实' } });
  expect(h.summaries[0][0]).toHaveProperty('sourceId');
  expect(h.summaries[0][0]).toHaveProperty('fileSha256');
  expect(await fs.readFile(file, 'utf8')).toBe(before);
});

it('reuses an original analysis-only cache when no vision model is configured', async () => {
  const h = await fixture(), analysis = { ...model, capabilities: ['text'] };
  const manifest = await h.services.materials.prepare(h.linked.id);
  const oldKey = [[analysis.id, analysis.baseUrl, analysis.modelId, analysis.protocol]];
  const file = h.cacheFile(oldKey), note = '旧主分析模型的完整文字事实';
  await atomic(file, { [`${manifest.files[0].version}:0`]: note });
  const before = await fs.readFile(file, 'utf8');
  expect(await h.chat('text-only', { model: analysis, models: [analysis] })).toMatchObject({ complete: true, text: '当前问题的独立回答' });
  expect(h.requests).toHaveLength(1);
  expect(h.requests[0].prompt).toMatch(/^用户问题：/);
  expect(h.summaries[0][0]).toMatchObject({ source: 'brief.txt [1]', note });
  expect(await fs.readFile(file, 'utf8')).toBe(before);
});

it('uses a role-specific cache for two models without reusing a swapped role or an unverified old chat key', async () => {
  const h = await fixture();
  const analysis = { ...model, capabilities: ['text'] }, vision = { ...model, id: 'vision', modelId: 'vision-model' };
  const oldChatKey = [analysis.id, analysis.baseUrl, analysis.modelId, vision.id, vision.baseUrl, vision.modelId];
  const manifest = await h.services.materials.prepare(h.linked.id), fragmentKey = `${manifest.files[0].version}:0`;
  await atomic(h.cacheFile(oldChatKey), { [fragmentKey]: '旧缓存没有协议证据' });
  const oldBytes = await fs.readFile(h.cacheFile(oldChatKey), 'utf8');
  const options = { model: analysis, models: [analysis, vision], settings: { webMode: 'off', visionModelId: vision.id } };
  await h.chat('first', options);
  expect(h.requests.filter(row => !row.prompt.startsWith('用户问题：'))).toHaveLength(1);
  expect(h.requests[0].prompt).not.toContain('本次问题-first');
  let rereads = 0;
  await h.services.materials.analyze(h.linked.id, materialObservationKey(analysis, vision), async () => { rereads++; return 'should be cached'; });
  expect(rereads).toBe(0);
  await h.services.materials.analyze(h.linked.id, materialObservationKey(vision, analysis), async () => { rereads++; return 'new role facts'; });
  expect(rereads).toBe(1);
  expect(await fs.readFile(h.cacheFile(oldChatKey), 'utf8')).toBe(oldBytes);
});

it('stops chat after a folder service failure without calling later folders, attachments, summary, or final answer', async () => {
  const h = await fixture({ '00-complete.txt': '已经完成的事实', '10-failed.txt': '服务超时的片段', '20-later.txt': '后续片段' });
  const laterDirectory = path.join(h.profile, 'later'); await fs.mkdir(laterDirectory);
  await fs.writeFile(path.join(laterDirectory, 'next.txt'), '下一个文件夹');
  const later = await h.folders.grant(laterDirectory, 'p');
  const manifest = await h.services.materials.prepare(h.linked.id);
  const complete = manifest.files.find(file => file.relativePath === '00-complete.txt');
  await atomic(h.cacheFile(materialObservationKey(model, model)), { [`${complete.version}:0`]: '缓存的成功事实' });
  h.models.text = async (config, prompt) => {
    h.requests.push({ config, prompt });
    throw Object.assign(new Error('HTTP 524 · synthetic gateway timeout'), { httpStatus: 524, category: 'provider_timeout' });
  };
  const result = await h.chat('timeout', { folders: [h.linked, later], documents: [{ name: 'attachment', content: '附件内容' }], images: [{ name: 'reference', source: 'synthetic-image' }] });
  expect(result).toMatchObject({ complete: false, awaitingInput: true });
  expect(result.text).toContain('成功记录已保留'); expect(result.text).toContain('HTTP 524');
  expect(h.requests).toHaveLength(1); expect(h.requests[0].prompt).toContain('10-failed.txt');
  expect(h.summaries).toHaveLength(0);
  expect(await h.services.materials.status(later.id)).toBeNull();
});

it('still answers from completed material when a failure belongs only to one fragment', async () => {
  const h = await fixture({ '00-rejected.txt': '超出单片段上下文', '10-readable.txt': '可读事实' });
  const original = h.models.text;
  h.models.text = async (config, prompt, ...rest) => {
    if (prompt.startsWith('完整整理以下资料') && prompt.includes('00-rejected.txt')) {
      h.requests.push({ config, prompt });
      throw Object.assign(new Error('fragment context limit'), { httpStatus: 400, category: 'context_limit' });
    }
    return original(config, prompt, ...rest);
  };
  const result = await h.chat('partial');
  expect(result.complete).toBe(false); expect(result.awaitingInput).toBeUndefined();
  expect(result.text).toContain('当前问题的独立回答');
  expect(h.summaries).toHaveLength(1);
  expect(h.requests.filter(row => row.prompt.startsWith('用户问题：'))).toHaveLength(1);
});
