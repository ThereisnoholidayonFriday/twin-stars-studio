import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { createAgentRpc } from '../desktop/agent-rpc.cjs';
import { createAgentProcess } from '../desktop/agent-process.cjs';
import { createCallLedger, normalizedUsage } from '../desktop/call-ledger.cjs';
import { createStudioModels } from '../desktop/studio-models.cjs';
import { createAgentMemory, projectEntries, brandKey } from '../desktop/agent-memory.cjs';
import { atomic, read } from '../desktop/service-storage.cjs';
import { forwardModel } from '../server/modelBridge.mjs';

const directories = [], processes = [];
const temporary = async () => { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-operations-')); directories.push(dir); return dir; };
const deferred = () => { let resolve; return { promise: new Promise(r => { resolve = r; }), resolve: value => resolve(value) }; };
afterEach(async () => { await Promise.allSettled(processes.splice(0).map(p => p.close())); for (const dir of directories.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });

it('uses scoped callbacks, rejects unknown methods, and rejects in-flight RPC when its process dies', async () => {
  let a, b; const gate = deferred();
  a = createAgentRpc(message => queueMicrotask(() => b.receive(message)), {});
  b = createAgentRpc(message => queueMicrotask(() => a.receive(message)), { observe: async callback => callback('actual observation'), hold: () => gate.promise });
  expect(await a.call('observe', [text => text.toUpperCase()])).toBe('ACTUAL OBSERVATION');
  await expect(a.call('constructor')).rejects.toThrow('未注册');
  const held = a.call('hold'); const result = expect(held).rejects.toMatchObject({ code: 'AGENT_DISCONNECTED' });
  a.close(); await result; b.close(); gate.resolve();
});

it.each(['direct', 'callback'])('preserves model failure and continuation metadata through %s RPC without extra error properties', async route => {
  const metadata = { code: 'MODEL_READ_FAILED', taskId: 'task-1', httpStatus: 524, status: 524, category: 'provider_timeout', errorCategory: 'provider_timeout', outputTruncated: true, partialText: 'saved segment', parts: 2, providerResult: { ok: false, httpStatus: 524, errorCategory: 'provider_timeout' } };
  const failure = Object.assign(new Error('gateway timeout'), metadata, { config: { apiKey: 'synthetic-private-value' }, headers: { Authorization: 'synthetic-private-value' }, request: 'synthetic-private-value' });
  const fail = () => { throw failure; };
  const messages = []; let a, b;
  const deliver = (target, message) => {
    const serialized = JSON.parse(JSON.stringify(message)); messages.push(serialized);
    queueMicrotask(() => target.receive(serialized));
  };
  a = createAgentRpc(message => deliver(b, message));
  b = createAgentRpc(message => deliver(a, message), { fail, observe: callback => callback() });
  try {
    const request = route === 'direct' ? a.call('fail') : a.call('observe', [fail]);
    await expect(request).rejects.toMatchObject({ message: 'gateway timeout', ...metadata });
    const replies = messages.filter(message => message.error);
    expect(replies).toHaveLength(route === 'direct' ? 1 : 2);
    expect(JSON.stringify(replies)).not.toContain('synthetic-private-value');
    expect(replies.every(message => !Object.hasOwn(message.error, 'stack'))).toBe(true);
  } finally { a.close(); b.close(); }
});

it('starts a real child, replaces it only after exit, and preserves the isolated profile', async () => {
  const profile = await temporary(), children = [];
  const runner = createAgentProcess({ profile, spawn: () => { const child = fork(path.resolve('desktop/agent-worker.cjs'), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); children.push(child); return child; } });
  processes.push(runner);
  expect(await runner.recover()).toMatchObject({ recovered: [], issues: [] });
  expect(runner.health()).toMatchObject({ state: 'running', mode: 'process' });
  expect(runner.health().pid).not.toBe(process.pid);
  const exited = new Promise(resolve => children[0].once('exit', resolve)); children[0].kill(); await exited;
  expect(runner.health().state).toBe('exited');
  expect(await runner.get('missing')).toBeNull();
  expect(children).toHaveLength(2);
  await runner.close(); expect(runner.health().state).toBe('closed');
  await expect(runner.get('missing')).rejects.toThrow('关闭');
}, 30000);

it('terminates a worker whose initialization failed before allowing a replacement', async () => {
  const directory = await temporary(), profile = path.join(directory, 'not-a-directory');
  await fs.writeFile(profile, 'fixture'); const children = [];
  const runner = createAgentProcess({ profile, spawn: () => { const child = fork(path.resolve('desktop/agent-worker.cjs'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); children.push(child); return child; } });
  processes.push(runner);
  await expect(runner.recover()).rejects.toThrow();
  expect(runner.health().state).toBe('exited');
  await expect(runner.recover()).rejects.toThrow();
  expect(children).toHaveLength(2); expect(children.every(child => child.exitCode !== null || child.signalCode !== null)).toBe(true);
}, 30000);

it('durably receives an image after worker disconnection, without replaying a billed attempt', async () => {
  const profile = await temporary(), ledger = createCallLedger(profile);
  const trace = { runId: 'run-1', attemptId: 'ATT-1', callId: 'call-1' }, root = path.join(profile, 'skill-runs/run-1');
  await atomic(path.join(root, 'studio-job.json'), { inFlight: { ...trace, phase: 'submitting' } });
  await atomic(path.join(root, 'dispatch/ATT-1.json'), { callId: trace.callId });
  const models = createStudioModels({ list: async () => [] }, async (_input, _fetch, _signal, progress) => {
    progress({ stage: 'generating', taskId: 'provider-1' });
    return { ok: true, taskId: 'provider-1', images: ['synthetic-result'], usage: { total_tokens: 20 } };
  }, ledger);
  const config = { id: 'm', baseUrl: 'https://example.invalid?secret=never-log', modelId: 'mock' };
  const result = await models.call(config, 'image', { prompt: 'private prompt' }, undefined, () => { throw Object.assign(new Error('worker exited'), { code: 'AGENT_DISCONNECTED' }); }, trace);
  expect(result.images).toEqual(['synthetic-result']);
  expect(await read(path.join(root, 'provider/ATT-1-transport.json'))).toMatchObject({ taskId: 'provider-1', status: 'completed' });
  expect(await read(path.join(root, 'provider/ATT-1.json'))).toEqual(result);
  await expect(models.call(config, 'image', {}, undefined, undefined, trace)).rejects.toThrow('不会重复提交');
  const report = await ledger.list('run-1'); expect(report).toMatchObject({ total: 1, images: 1, tokens: 20, cost: null });
  expect(JSON.stringify(report)).not.toMatch(/private prompt|never-log/);
});

it('rejects a concurrent duplicate and reports an interrupted request as uncertain after restart', async () => {
  const profile = await temporary(), ledger = createCallLedger(profile), gate = deferred(), entered = deferred();
  const call = ledger.run({}, 'chat', { callId: 'same', runId: 'r' }, async () => { entered.resolve(); await gate.promise; return { ok: true }; });
  const duplicate = expect(ledger.run({}, 'chat', { callId: 'same' }, () => { throw new Error('must not execute'); })).rejects.toThrow('不会重复提交');
  await entered.promise; await duplicate;
  expect(await createCallLedger(profile).list('r')).toMatchObject({ uncertain: 1, cost: null });
  gate.resolve(); await call;
  expect(await ledger.list('r')).toMatchObject({ uncertain: 0, missingUsage: 1 });
  await atomic(path.join(profile, 'call-ledger', 'bad.json'), { callId: 'bad' });
  expect(await ledger.list('r')).toMatchObject({ total: 1, issues: ['bad.json'] });
  expect(normalizedUsage({ input_tokens: -1, total_tokens: '99', output_tokens: 4, apiKey: 'secret' })).toEqual({ outputTokens: 4 });
  expect(normalizedUsage({ prompt_tokens:100,completion_tokens:50,prompt_tokens_details:{cached_tokens:80},completion_tokens_details:{reasoning_tokens:30} })).toEqual({inputTokens:100,outputTokens:50,cachedInputTokens:80,reasoningTokens:30});
});

it('counts each truncated text segment separately and keeps unsupported usage unknown', async () => {
  const profile = await temporary(), ledger = createCallLedger(profile); let calls = 0;
  const models = createStudioModels({ list: async () => [] }, async () => ++calls === 1 ? { ok: false, outputTruncated: true, partialText: 'first', usage: { output_tokens: 10 } } : { ok: true, text: 'second' }, ledger);
  expect(await models.text({ id: 'm', baseUrl: 'https://example.invalid', modelId: 'mock' }, 'prompt', [], undefined, '', undefined, {}, { runId: 'r', role: 'analysis' })).toBe('firstsecond');
  expect(await ledger.list('r')).toMatchObject({ total: 2, missingUsage: 1 });
});

it('preserves actual provider usage even when a text response was truncated', async () => {
  const result = await forwardModel({ config: { id: 'm', baseUrl: 'https://example.invalid/v1', modelId: 'mock', protocol: 'openai' }, token: 'synthetic-test-token', action: 'chat', messages: [{ role: 'user', content: 'synthetic' }] }, async () => new Response(JSON.stringify({ choices: [{ message: { content: 'partial' }, finish_reason: 'length' }], usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 } }), { status: 200, headers: { 'content-type': 'application/json' } }));
  expect(result.outputTruncated).toBe(true);
  expect(normalizedUsage(result.usage)).toEqual({ inputTokens: 40, outputTokens: 20, totalTokens: 60 });
});

it('only accepts live project memory sources and honors the shared off switch', () => {
  const entry = { id: 'e', text: 'warm material', updatedAt: new Date().toISOString(), source: { channel: 'workbench', id: 'u', text: 'warm' } };
  const project = { memory: { version: 1, enabled: true, entries: [entry] }, messages: [{ id: 'u', role: 'user', text: 'warm' }] };
  expect(projectEntries(project)).toHaveLength(1);
  expect(projectEntries({ ...project, messages: [{ ...project.messages[0], deletedAt: 'now' }] })).toEqual([]);
  expect(projectEntries({ ...project, messages: [{ ...project.messages[0], text: 'cold' }] })).toEqual([]);
  expect(projectEntries({ ...project, memory: { ...project.memory, enabled: false } })).toEqual([]);
  expect(brandKey({ brand: 'same name' })).toBeNull();
});

it('uses the pinned V6 memory CLI for brand isolation, reuse, correction and invalidation', async () => {
  const profile = await temporary(), memory = createAgentMemory(profile);
  const project = { id: 'p1', brandProfileId: 'brand-a' }, other = { id: 'p2', brandProfileId: 'brand-b' };
  const record = await memory.record({ project, content: '自然木纹', applicability: '原木主图' });
  expect(record.source.type).toBe('explicit_user_feedback');
  expect(await memory.query({ project: other })).toEqual([]);
  expect(await memory.query({ project: { ...project, id: 'p2' } })).toHaveLength(1);
  await expect(memory.invalidate({ project: other, recordId: record.record_id, reason: 'wrong brand' })).rejects.toThrow();
  const revised = await memory.record({ project, content: '保留自然木纹与中性色', applicability: '原木主图', supersedes: record.record_id });
  expect((await memory.context(project)).brand.map(row => row.record_id)).toEqual([revised.record_id]);
  expect((await memory.context({ ...project, memory: { enabled: false } })).brand).toEqual([]);
  await memory.invalidate({ project, recordId: revised.record_id, reason: '用户撤回' });
  expect(await memory.query({ project })).toEqual([]);
  const stored = await read(path.join(profile, 'brand-memory', brandKey(project), 'memory.json'));
  expect(stored.history).toHaveLength(3); expect(stored.records).toHaveLength(2);
}, 60000);
