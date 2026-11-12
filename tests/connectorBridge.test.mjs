import { it, expect, afterEach, vi } from 'vitest';
import http from 'node:http';
import path from 'node:path';
import { createConnectorService } from '../desktop/connector-service.cjs';
import { createRemoteTaskBridge } from '../desktop/remote-task-bridge.cjs';
const cleanup = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function fixture(allowResume = false) {
  const runs = new Map([['run-one', { id: 'run-one', projectId: 'project-one', status: 'running', input: { secret: 'private' } }]]);
  const runner = { get: vi.fn(async id => runs.get(id)), pause: vi.fn(async id => { runs.get(id).status = 'paused'; }), resume: vi.fn(async id => { runs.get(id).status = 'running'; }) };
  const bridge = createRemoteTaskBridge(runner); cleanup.push(() => bridge.close());
  const settings = { runIds: ['run-one'], dmPolicy: 'allowlist', allowedUsers: 'sandbox-user', allowResume };
  const connection = await bridge.start(settings);
  const service = createConnectorService(); cleanup.push(() => service.close());
  const connector = { id: 'sandbox', type: 'MCP', endpoint: connection.url };
  const call = (tool, args = {}) => service.execute({ connector, tool, arguments: { runId: 'run-one', ...args }, confirmed: true });
  return { runner, bridge, service, connector, connection, settings, call };
}
it('discovers real HTTP MCP tools, scopes reads, and requires explicit execution approval', async () => {
  const f = await fixture();
  const result = await f.service.connect({ connector: f.connector, token: f.connection.token });
  expect(result.tools.map(t => t.name)).toEqual(['studio_task_status', 'studio_task_pause']);
  await expect(f.service.execute({ connector: f.connector, tool: 'studio_task_pause', arguments: {} })).rejects.toThrow('确认');
  const state = await f.call('studio_task_status');
  expect(JSON.parse(state.content[0].text)).toMatchObject({ id: 'run-one', status: 'running' });
  expect(JSON.stringify(state)).not.toContain('private');
  expect((await f.call('studio_task_status', { runId: 'run-other' })).isError).toBe(true);
  await expect(f.call('studio_task_resume')).rejects.toThrow('发现清单');
  await expect(f.service.execute({ connector: { ...f.connector, endpoint: f.connection.url + '/' }, confirmed: true, arguments: {} })).rejects.toThrow('配置已改变');
  expect(f.runner.pause).not.toHaveBeenCalled();
}, 30000); // Cold MCP SDK imports and real loopback HTTP handshake on Windows.
it('deduplicates write receipts, prevents reuse for another operation and permits only paused resume', async () => {
  const f = await fixture(true); await f.service.connect({ connector: f.connector, token: f.connection.token });
  expect((await f.call('studio_task_resume', { requestId: 'resume-early' })).isError).toBe(true);
  expect((await f.call('studio_task_pause', { requestId: 'pause-once' })).isError).not.toBe(true);
  await f.call('studio_task_pause', { requestId: 'pause-once' }); expect(f.runner.pause).toHaveBeenCalledTimes(1);
  expect((await f.call('studio_task_resume', { requestId: 'pause-once' })).isError).toBe(true);
  await f.call('studio_task_resume', { requestId: 'resume-once' }); expect(f.runner.resume).toHaveBeenCalledTimes(1);
  expect((await f.call('studio_task_pause', { requestId: 'bad' })).isError).toBe(true);
});
it('rejects missing credentials, browser origins, invalid scope and revoked credentials', async () => {
  const f = await fixture();
  expect((await fetch(f.connection.url, { method: 'POST', body: '{}' })).status).toBe(401);
  expect((await fetch(f.connection.url, { method: 'POST', headers: { Authorization: 'Bearer é'.repeat(64) }, body: '{}' })).status).toBe(401);
  expect((await fetch(f.connection.url, { method: 'POST', headers: { Authorization: `Bearer ${f.connection.token}`, Origin: 'https://untrusted.example' }, body: '{}' })).status).toBe(403);
  await expect(f.bridge.start({ ...f.settings, dmPolicy: 'open' })).rejects.toThrow('限定');
  await expect(f.bridge.start({ ...f.settings, runIds: ['missing'] })).rejects.toThrow('不存在');
  await expect(f.service.connect({ connector: f.connector, token: 'wrong' })).rejects.toThrow('连接未完成');
  await f.bridge.stop(); expect(f.bridge.status().enabled).toBe(false);
  const renewed = await f.bridge.start(f.settings); expect(renewed.token).not.toBe(f.connection.token);
  expect(JSON.stringify(f.bridge.status())).not.toContain(renewed.token);
  expect(renewed.config).not.toContain(renewed.token);
});
it('rejects pending mutation after authorization is revoked', async () => {
  const f = await fixture(); await f.service.connect({ connector: f.connector, token: f.connection.token });
  let release, entered; const ready = new Promise(resolve => { entered = resolve; });
  f.runner.get.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ id: 'run-one', status: 'running' }); entered(); }));
  const pending = f.call('studio_task_pause', { requestId: 'pending-pause' }).catch(() => null);
  await ready; await f.bridge.stop(); release(); await pending;
  await new Promise(resolve => setTimeout(resolve, 20)); expect(f.runner.pause).not.toHaveBeenCalled();
});
it('disconnects an MCP tool while its server is still waiting, without retrying it', async () => {
  const f = await fixture(); await f.service.connect({ connector: f.connector, token: f.connection.token });
  let entered, release; const ready = new Promise(resolve => { entered = resolve; });
  f.runner.get.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ id: 'run-one', status: 'running' }); entered(); }));
  const pending = f.call('studio_task_status').catch(error => error);
  await ready;
  await f.service.disconnect({ id: f.connector.id });
  const result = await pending;
  expect(result.message).toContain('未自动重试');
  release();
  await expect(f.call('studio_task_status')).rejects.toThrow('连接已失效');
});
it('runs local API GET/POST, preserves streamed Unicode, redacts token and blocks duplicates', async () => {
  let hits = 0;
  const server = http.createServer(async (req, res) => {
    hits++; let body = ''; for await (const chunk of req) body += chunk;
    await new Promise(resolve => setTimeout(resolve, 30));
    const bytes = Buffer.from(JSON.stringify({ method: req.method, url: req.url, body, text: '中文结果', token: req.headers.authorization }));
    res.write(bytes.subarray(0, bytes.length - 7)); setTimeout(() => res.end(bytes.subarray(bytes.length - 7)), 5);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); cleanup.push(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const service = createConnectorService(); cleanup.push(() => service.close());
  const connector = { id: 'api', type: 'API', endpoint: `http://127.0.0.1:${server.address().port}/echo` };
  expect((await service.connect({ connector, token: 'sandbox-token' })).status).toBe('ready'); expect(hits).toBe(0);
  const input = { connector, confirmed: true, tool: 'POST', arguments: { message: '你好' } };
  const pending = service.execute(input); await expect(service.execute(input)).rejects.toThrow('重复');
  const result = await pending; expect(result.ok).toBe(true); expect(result.body).toContain('中文结果'); expect(result.body).not.toContain('sandbox-token');
  expect(JSON.parse((await service.execute({ ...input, tool: 'GET', arguments: { a: '中文' } })).body).url).toContain('a=');
  expect(hits).toBe(2);
  await service.disconnect({ id: 'api' }); await expect(service.execute(input)).rejects.toThrow('失效');
  await expect(service.connect({ connector: { ...connector, endpoint: 'http://external.example' } })).rejects.toThrow('HTTPS');
});
it('does not retry ambiguous API failures and rejects connections after shutdown', async () => {
  let hits = 0; const server = http.createServer((req) => { hits++; req.socket.destroy(); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); cleanup.push(() => new Promise(resolve => server.close(resolve)));
  const service = createConnectorService(); cleanup.push(() => service.close());
  const connector = { id: 'api', type: 'API', endpoint: `http://127.0.0.1:${server.address().port}` };
  await service.connect({ connector });
  await expect(service.execute({ connector, confirmed: true, tool: 'POST', arguments: {} })).rejects.toThrow('未自动重试'); expect(hits).toBe(1);
  await service.close(); await expect(service.connect({ connector })).rejects.toThrow('关闭');
});
it('starts a real stdio MCP process and prevents competing connects', async () => {
  const service = createConnectorService(); cleanup.push(() => service.close());
  const connector = { id: 'stdio', type: 'MCP', endpoint: JSON.stringify({ command: process.execPath, args: [path.resolve('tests/fixtures/connector-stdio.mjs')] }) };
  const pending = service.connect({ connector });
  await expect(service.connect({ connector })).rejects.toThrow('正在连接');
  expect((await pending).tools[0].name).toBe('echo');
  expect((await service.execute({ connector, confirmed: true, tool: 'echo', arguments: { text: '本地沙盒' } })).content[0].text).toContain('本地沙盒');
  await service.disconnect({ id: connector.id });
  await expect(service.execute({ connector, confirmed: true, arguments: {} })).rejects.toThrow('失效');
});
it('cancels an in-progress connection without invalidating a replacement', async () => {
  const f = await fixture();
  const pending = f.service.connect({ connector: f.connector, token: f.connection.token }).catch(error => error);
  const disconnected = f.service.disconnect({ id: f.connector.id });
  const next = { ...f.connector, type: 'API' };
  expect((await f.service.connect({ connector: next })).status).toBe('ready');
  await disconnected; expect(await pending).toBeInstanceOf(Error);
  const result = await f.service.execute({ connector: next, tool: 'POST', arguments: {}, confirmed: true });
  expect(result.status).toBe(401);
});
