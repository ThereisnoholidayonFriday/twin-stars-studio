import { afterEach, expect, it, vi } from 'vitest';
import { clearModelKey, modelRequest, setModelKey } from './modelApi';
import type { ModelConfig, Project } from './types';

const model: ModelConfig = {
  id: 'transport-test', name: 'Transport', provider: 'test',
  baseUrl: 'https://example.invalid/v1', modelId: 'test',
  capabilities: ['text', 'vision', 'image', 'edit', 'mask'],
  status: 'unverified', concurrency: 1,
};
const result = { ok: true, text: 'actual result', elapsedMs: 12, checkedAt: '2026-11-10T00:00:00Z' };
const taskId = 'persisted-task';

afterEach(() => {
  clearModelKey(model.id);
  vi.unstubAllGlobals();
});

function desktop(wait: () => unknown = () => result) {
  let listener: (event: any) => void = () => {};
  const unsubscribe = vi.fn();
  const services = {
    onEvent: vi.fn((callback: typeof listener) => { listener = callback; return unsubscribe; }),
    call: vi.fn(async (action: string, _input: any) => {
      if (action === 'tasks.submit') return { ok: true, data: { id: taskId } };
      if (action === 'tasks.wait') return { ok: true, data: await wait() };
      if (action === 'tasks.control') return { ok: true, data: {} };
      throw new Error(`Unexpected action: ${action}`);
    }),
  };
  vi.stubGlobal('window', { studioDesktop: { services } });
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  return { services, unsubscribe, fetcher, emit: (event: any) => listener(event) };
}

it.each([undefined, {}])('uses the local HTTP bridge when desktop services are absent (%s)', async browser => {
  vi.stubGlobal('window', browser);
  setModelKey(model, 'session-only-key');
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: result })));
  vi.stubGlobal('fetch', fetcher);
  expect(await modelRequest(model, 'chat', { messages: [{ role: 'user', content: 'hello' }] })).toEqual(result);
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, request] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('/api/studio/model');
  expect(JSON.parse(request.body as string)).toMatchObject({ action: 'chat', token: 'session-only-key' });
});

it('uses one durable desktop task, forwards its progress and keeps credentials out of task input', async () => {
  const bridge = desktop(() => {
    bridge.emit({ id: 'another-task', progress: { stage: 'queued' } });
    bridge.emit({ id: taskId, progress: { stage: 'generating' } });
    return result;
  });
  setModelKey(model, 'session-only-key');
  const onProgress = vi.fn();
  const scope = { projectId: 'p', channel: 'canvas' as const, sessionId: 'canvas-2' };
  const project = { id: 'p', activeCanvasId: 'canvas-2' } as Project;
  expect(await modelRequest(model, 'image', {
    project, scope, prompt: 'edit', images: ['original'], mask: 'native-alpha-mask', onProgress,
  })).toEqual(result);
  expect(bridge.services.call.mock.calls.map(([action]) => action)).toEqual(['tasks.submit', 'tasks.wait']);
  expect(bridge.services.call.mock.calls[0][1]).toMatchObject({
    kind: 'model', scope,
    input: { model: { id: model.id }, action: 'image', project, payload: { prompt: 'edit', images: ['original'], mask: 'native-alpha-mask' } },
  });
  expect(JSON.stringify(bridge.services.call.mock.calls)).not.toContain('session-only-key');
  expect(onProgress.mock.calls).toEqual([[{ stage: 'generating' }]]);
  expect(bridge.unsubscribe).toHaveBeenCalledOnce();
  expect(bridge.fetcher).not.toHaveBeenCalled();
});

it.each(['tasks.submit', 'tasks.wait'])('does not retry through HTTP after a desktop %s failure', async failedAction => {
  const bridge = desktop();
  bridge.services.call.mockImplementation(async action => {
    if (action === failedAction) return { ok: false, data: undefined, error: 'connection lost; result unknown' };
    return { ok: true, data: { id: taskId } };
  });
  expect((await modelRequest(model, 'chat')).error).toContain('result unknown');
  expect(bridge.services.call.mock.calls.filter(([action]) => action === 'tasks.submit')).toHaveLength(1);
  expect(bridge.fetcher).not.toHaveBeenCalled();
  expect(bridge.unsubscribe).toHaveBeenCalledTimes(failedAction === 'tasks.wait' ? 1 : 0);
});

it.each([undefined, { text: 'missing status' }])('rejects a malformed desktop result without resubmitting (%s)', async value => {
  const bridge = desktop(() => value);
  const reply = await modelRequest(model, 'chat');
  expect(reply.ok).toBe(false);
  expect(reply.error).toContain('未返回有效结果');
  expect(bridge.fetcher).not.toHaveBeenCalled();
  expect(bridge.unsubscribe).toHaveBeenCalledOnce();
});

it('stops a desktop task on cancellation and does not present a late result as an active success', async () => {
  let finish!: (value: typeof result) => void;
  const bridge = desktop(() => new Promise(resolve => { finish = resolve; }));
  const abort = new AbortController();
  const pending = modelRequest(model, 'chat', { signal: abort.signal });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  abort.abort();
  expect(bridge.services.call).toHaveBeenCalledWith('tasks.control', { id: taskId, projectId: 'workspace', action: 'pause' });
  // The worker may retain a result even when the provider cannot cancel it.
  finish(result);
  expect(await pending).toMatchObject({ ok: false, error: expect.stringContaining('已停止') });
  expect(bridge.fetcher).not.toHaveBeenCalled();
  expect(bridge.unsubscribe).toHaveBeenCalledOnce();
});

it('does not submit an already cancelled request', async () => {
  const bridge = desktop(), abort = new AbortController();
  abort.abort();
  expect((await modelRequest(model, 'chat', { signal: abort.signal })).ok).toBe(false);
  expect(bridge.services.call).not.toHaveBeenCalled();
  expect(bridge.fetcher).not.toHaveBeenCalled();
});

it('keeps explicit capability and connection probes on HTTP even in the desktop renderer', async () => {
  const bridge = desktop();
  bridge.fetcher.mockImplementation(async () => new Response(JSON.stringify({ data: result })));
  expect((await modelRequest(model, 'chat', { token: 'probe-key' })).ok).toBe(true);
  expect((await modelRequest(model, 'connection', { token: 'probe-key' })).ok).toBe(true);
  expect(bridge.services.call).not.toHaveBeenCalled();
  expect(bridge.fetcher).toHaveBeenCalledTimes(2);
});
