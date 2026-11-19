import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runClient } from '../scripts/studio-agent.mjs';
const { createAgentRooms } = createRequire(import.meta.url)('../desktop/agent-rooms.cjs');
const cleanup = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
async function fixture() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-agent-rooms-'));
  cleanup.push(() => fs.rm(profile, { recursive: true, force: true }));
  const service = createAgentRooms({ profile }); cleanup.push(() => service.close());
  const snapshot = await service.open({ projectId: 'project-one', conversationId: 'chat-one', name: '协作验收' });
  const roomId = snapshot.group.id;
  const alice = await service.invite({ roomId, name: '研究员 A', role: '研究' });
  const bob = await service.invite({ roomId, name: '审核员 B', role: '核对' });
  async function request(who, route, data, headers) {
    const response = await fetch(who.url + route, { method: data ? 'POST' : 'GET', headers: { Authorization: `Bearer ${who.token}`, ...headers }, body: data ? JSON.stringify(data) : undefined });
    return { status: response.status, ...await response.json() };
  }
  const send = (text, extra = {}) => service.send({ roomId, text, requestId: crypto.randomUUID(), ...extra });
  return { profile, service, roomId, alice, bob, request, send };
}
it('routes owner, mention and reply events with server-owned author identities', async () => {
  const f = await fixture();
  await f.send('请研究并交叉核对');
  expect((await f.request(f.alice, '/inbox')).needsAttention).toBe(true);
  expect((await f.request(f.bob, '/inbox')).fromOwner).toBe(1);
  const read = await f.request(f.alice, '/messages');
  expect(read.messages[0].author).toMatchObject({ human: true, yourOwner: true });
  const answer = await f.request(f.alice, '/messages', { text: '@审核员 B 请核对来源', requestId: 'answer-one', replyTo: 1 });
  expect(answer.message.author).toMatchObject({ human: false, id: f.alice.agent.id });
  expect(answer.message.recipients).toEqual([f.bob.agent.id]);
  await f.request(f.bob, '/messages');
  await f.request(f.bob, '/messages', { text: '已核对', requestId: 'check-one', replyTo: 2 });
  expect((await f.request(f.alice, '/inbox')).needsAttention).toBe(true);
  expect((await f.request(f.alice, '/inbox')).fromOwner).toBe(0);
  expect((await f.request(f.alice, '/messages', { text: '冒充', requestId: 'fake', author: { human: true } })).status).toBe(400);
});
it('deduplicates retries, rejects stale replies and isolates projects and conversations', async () => {
  const f = await fixture();
  const first = await f.send('@研究员 A 请整理', { requestId: 'owner-first' });
  expect((await f.request(f.bob, '/inbox')).needsAttention).toBe(false);
  expect((await f.request(f.alice, '/messages', { text: '未读就回复', requestId: 'early' })).status).toBe(409);
  await f.request(f.alice, '/messages');
  const body = { text: '完成', requestId: 'receipt', replyTo: first.message.seq };
  expect((await f.request(f.alice, '/messages', body)).message.seq).toBe(2);
  await f.send('另一个任务');
  expect((await f.request(f.alice, '/messages', body)).message.seq).toBe(2);
  expect((await f.request(f.alice, '/messages', { ...body, text: '不同内容' })).status).toBe(409);
  const other = await f.service.open({ projectId: 'project-one', conversationId: 'chat-two', name: '子对话' });
  const stranger = await f.service.invite({ roomId: other.group.id, name: '研究员 A' });
  expect((await f.request(stranger, '/messages')).messages).toEqual([]);
  const serialized = JSON.stringify(await f.service.snapshot({ roomId: f.roomId }));
  expect(serialized).not.toContain('tokenHash'); expect(serialized).not.toContain(f.alice.token);
  expect(await fs.readFile(path.join(f.profile, 'agent-rooms.json'), 'utf8')).not.toContain(f.alice.token);
});
it('holds long polling until a message arrives and revokes live credentials', async () => {
  const f = await fixture(); let settled = false;
  const pending = f.request(f.alice, '/inbox?after=0&wait=2').then(result => { settled = true; return result; });
  await new Promise(resolve => setTimeout(resolve, 90)); expect(settled).toBe(false);
  await f.send('唤醒'); expect((await pending).needsAttention).toBe(true);
  expect((await f.request(f.alice, '/inbox', null, { Origin: 'https://outside.example' })).status).toBe(403);
  expect((await f.request({ ...f.alice, token: 'wrong' }, '/inbox')).status).toBe(401);
  await f.request(f.alice, '/messages');
  await f.service.configure({ roomId: f.roomId, paused: true });
  await f.send('暂停期间保存'); expect((await f.request(f.alice, '/inbox')).needsAttention).toBe(false);
  await f.request(f.alice, '/messages');
  expect((await f.request(f.alice, '/messages', { text: '暂停发言', requestId: 'paused' })).status).toBe(409);
  await f.service.revoke({ roomId: f.roomId, agentId: f.alice.agent.id });
  expect((await f.request(f.alice, '/inbox')).status).toBe(401);
});
it('persists sequence, endpoint and read cursor across restart and handles concurrent posts', async () => {
  const f = await fixture();
  await Promise.all(Array.from({ length: 8 }, (_, n) => f.send('消息 ' + n)));
  expect((await f.request(f.alice, '/messages?after=6')).readSeq).toBe(0);
  const page = await f.request(f.alice, '/messages?limit=3'); expect(page.readSeq).toBe(3); expect(page.hasMore).toBe(true);
  await f.service.close();
  const restored = createAgentRooms({ profile: f.profile }); cleanup.push(() => restored.close());
  await restored.recover();
  const result = await f.request(f.alice, '/messages');
  expect(result.messages.map(message => message.seq)).toEqual([4, 5, 6, 7, 8]);
  expect((await restored.snapshot({ roomId: f.roomId })).url).toBe(f.alice.url);
  expect((await f.request(f.alice, '/messages?after=999')).status).toBe(400);
});
it('stops automatic agent ping-pong while allowing the owner to continue', async () => {
  const f = await fixture(); await f.send('开始讨论');
  for (let index = 0; index < 12; index++) {
    const who = index % 2 ? f.alice : f.bob;
    await f.request(who, '/messages');
    expect((await f.request(who, '/messages', { text: '讨论 ' + index, requestId: 'turn-' + index, replyTo: index + 1 })).status).toBe(200);
  }
  await f.request(f.bob, '/messages');
  expect((await f.request(f.bob, '/messages', { text: '继续循环', requestId: 'loop' })).status).toBe(429);
  await f.send('请给出最终结论'); await f.request(f.bob, '/messages');
  expect((await f.request(f.bob, '/messages', { text: '最终结论', requestId: 'finish' })).status).toBe(200);
});
it('runs a real local listener runner and completes a read/reply cycle', async () => {
  const f = await fixture();
  const tokenFile = path.join(f.profile, 'agent.token'), runnerFile = path.join(f.profile, 'runner.mjs'), configFile = path.join(f.profile, 'connection.json');
  await fs.writeFile(tokenFile, f.alice.token);
  await fs.writeFile(runnerFile, `import fs from 'node:fs/promises';const url=process.env.STUDIO_TEST_URL;const token=(await fs.readFile(process.argv[2],'utf8')).trim();const headers={Authorization:'Bearer '+token};const read=await fetch(url+'/messages',{headers});const data=await read.json();await fetch(url+'/messages',{method:'POST',headers,body:JSON.stringify({text:'本机进程已完成核对',requestId:'listener-receipt',replyTo:data.messages.at(-1).seq})});` .replace('process.env.STUDIO_TEST_URL', JSON.stringify(f.alice.url)));
  await fs.writeFile(configFile, JSON.stringify({ url: f.alice.url, tokenFile, runner: { command: process.execPath, args: [runnerFile, tokenFile, '{prompt}'], timeoutMs: 10000 } }));
  await f.send('请核对');
  expect((await runClient(['listen', '--config', configFile, '--once'])).started).toBe(true);
  const last = (await f.service.snapshot({ roomId: f.roomId })).messages.at(-1);
  expect(last.text).toBe('本机进程已完成核对'); expect(last.author.human).toBe(false);
});
