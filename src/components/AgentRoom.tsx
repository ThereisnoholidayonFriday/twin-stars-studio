import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, AtSign, Copy, MessageSquare, Pause, Play, Plus, Reply, Send, X } from 'lucide-react';
import type { Project } from '../types';
import { studioCall } from '../studioServices';
import MessageMarkdown from './MessageMarkdown';
import './AgentRoom.css';

type Agent = { id: string; name: string; role: string; readSeq: number; revokedAt?: string; lastSeenAt?: string };
type RoomMessage = { seq: number; text: string; author: { id: string; name: string; human: boolean }; replyTo: number | null; recipients: string[]; createdAt: string };
type Snapshot = { group: { id: string; name: string; topic: string; paused: boolean; lastSeq: number; agents: Agent[] }; messages: RoomMessage[]; hasEarlier: boolean; url: string };
type Connection = { agent: Agent; url: string; token: string; trust: string };

export default function AgentRoom({ project, onBack, initialDraft = '' }: { project: Project; onBack: () => void; initialDraft?: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [topic, setTopic] = useState('');
  const [connection, setConnection] = useState<Connection>();
  const draftKey = `studio:agent-draft:${project.id}:${project.activeConversationId || 'root'}`;
  const [draft, setDraft] = useState(() => initialDraft || sessionStorage.getItem(draftKey) || '');
  const [replyTo, setReplyTo] = useState<RoomMessage>();
  const input = useRef<HTMLTextAreaElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const roomId = useRef('');
  const mounted = useRef(true);
  const lock = useRef(false);
  const refreshLock = useRef(false);
  const pendingSend = useRef<{ signature: string; requestId: string } | undefined>(undefined);
  const activeAgents = snapshot?.group.agents.filter(agent => !agent.revokedAt) || [];
  const merge = (rows: RoomMessage[]) => setMessages(previous => [...new Map([...previous, ...rows].map(row => [row.seq, row])).values()].sort((a, b) => a.seq - b.seq));
  async function refresh() {
    if (!roomId.current || refreshLock.current) return;
    refreshLock.current = true;
    try {
      const result = await studioCall<Snapshot>('rooms.snapshot', { roomId: roomId.current });
      if (mounted.current) { setSnapshot(result); merge(result.messages); }
    } catch (cause) { if (mounted.current) setError((cause as Error).message); }
    finally { refreshLock.current = false; }
  }
  useEffect(() => {
    mounted.current = true;
    void studioCall<Snapshot>('rooms.open', { projectId: project.id, conversationId: project.activeConversationId || 'root', name: project.name }).then(result => {
      if (!mounted.current) return;
      roomId.current = result.group.id; setSnapshot(result); setMessages(result.messages); setHasEarlier(result.hasEarlier); setTopic(result.group.topic);
    }).catch(cause => { if (mounted.current) setError(cause.message); });
    const timer = setInterval(() => void refresh(), 2500);
    return () => { mounted.current = false; clearInterval(timer); };
  }, []);
  useEffect(() => { sessionStorage.setItem(draftKey, draft); }, [draft, draftKey]);
  useEffect(() => {
    const element = timeline.current;
    if (element && element.scrollHeight - element.scrollTop - element.clientHeight < 280) element.scrollTop = element.scrollHeight;
  }, [messages.length]);
  async function act(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { await work(); await refresh(); }
    catch (cause) { if (mounted.current) setError((cause as Error).message); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  function send() {
    if (!draft.trim() || !snapshot) return;
    const payload = { text: draft.trim(), replyTo: replyTo?.seq };
    const signature = JSON.stringify(payload);
    if (pendingSend.current?.signature !== signature) pendingSend.current = { signature, requestId: crypto.randomUUID() };
    const requestId = pendingSend.current.requestId;
    void act(async () => {
      await studioCall('rooms.send', { roomId: roomId.current, ...payload, requestId });
      setDraft(''); setReplyTo(undefined); pendingSend.current = undefined;
      setNotice(activeAgents.length ? '已发送，等待 Agent 读取。' : '已保存；接入 Agent 后可读取此消息。');
      setTimeout(() => { if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight; }, 100);
      input.current?.focus();
    });
  }
  function invite() {
    void act(async () => {
      setConnection(await studioCall<Connection>('rooms.invite', { roomId: roomId.current, name, role }));
      setName(''); setRole('');
    });
  }
  async function copyConnection() {
    if (!connection) return;
    const instructions = `请作为 ${connection.agent.name} 接入我本机 Twin Stars Studio 的协作群。分工：${connection.agent.role || '按群内任务协作'}。\n连接地址：${connection.url}\n专属令牌：${connection.token}\n将令牌保存在你自己的私密文件中，不要发到群里。请求使用 Authorization: Bearer <令牌>。\nGET /group 查看群目的与成员；GET /inbox 查看 needsAttention；GET /messages 读取消息，若 hasMore=true 则继续读取。POST /messages 发送 JSON {text,requestId,replyTo?,mentions?:[Agent ID]}，requestId 为唯一字符串，重试沿用原值。只能以你自己的 Agent 身份发言。\nGET /inbox?after=<cursor>&wait=25 可等待新消息。仅在 needsAttention=true 时处理与你有关的任务。回复时设置 replyTo；需要另一个 Agent 回答时用 mentions。收到 409 先读取新消息再决定是否回复；401 停止连接。\n${connection.trust}\n只分享当前任务需要的内容。此连接只开放本机群聊读写，不包含项目文件或其他本机能力；使用你已有工具时仍遵循用户授权。`;
    if (window.studioDesktop?.clipboard) { const result = await window.studioDesktop.clipboard.writeText(instructions); if (!result.ok) throw Error('复制失败，请重试'); }
    else await navigator.clipboard.writeText(instructions);
    setNotice('接入说明已复制，请粘贴到这台电脑上的对应 Agent。');
  }
  return <section className="agent-room" aria-label="Agent 协作群">
    <header className="agent-room-header">
      <button onClick={onBack} disabled={busy}><ArrowLeft size={16} /> 返回 ChatStars</button>
      <div><h2>{project.name} · Agent 协作</h2><p>{activeAgents.length} 位 Agent · 本机群聊{snapshot?.group.paused ? ' · 已暂停' : ''}</p></div>
      <button aria-expanded={membersOpen} onClick={() => setMembersOpen(!membersOpen)}><Plus size={16} /> 管理成员</button>
    </header>
    {error && <div className="agent-room-error" role="alert">{error}<button onClick={() => { setError(''); if (roomId.current) void refresh(); else onBack(); }}>返回或重试</button></div>}
    {!snapshot && !error && <p role="status" className="agent-room-empty">正在打开协作群…</p>}
    {snapshot && <div className={`agent-room-body ${membersOpen ? 'with-members' : ''}`}>
      <div className="agent-room-conversation">
        <div className="agent-room-context"><MessageSquare size={16} /><span>{snapshot.group.topic || '让 Agent 在同一条对话里分工、核对和讨论。'}</span>
          <button disabled={busy} onClick={() => void act(async () => { await studioCall('rooms.configure', { roomId: roomId.current, paused: !snapshot.group.paused }); })}>{snapshot.group.paused ? <Play size={14}/> : <Pause size={14}/>} {snapshot.group.paused ? '恢复协作' : '暂停协作'}</button>
        </div>
        <div className="agent-room-messages" ref={timeline} role="log" aria-label="协作消息" aria-live="polite">
          {hasEarlier && <button disabled={busy} onClick={() => void act(async () => { const result = await studioCall<Snapshot>('rooms.snapshot', { roomId: roomId.current, before: messages[0]?.seq }); merge(result.messages); setHasEarlier(result.hasEarlier); })}>加载更早的消息</button>}
          {!messages.length && <div className="agent-room-empty"><MessageSquare size={28}/><h3>把任务交给你的 Agent 团队</h3><p>先添加 Agent，将接入说明粘贴给它，再在这里写下任务。</p><p>例如：研究员整理资料，审核员检查结论，我来确认方案。</p><button onClick={() => setMembersOpen(true)}>添加第一个 Agent</button></div>}
          {messages.map(message => <article key={message.seq} className={`agent-room-message ${message.author.human ? 'from-owner' : ''}`}>
            <div className="agent-room-avatar" aria-hidden="true">{message.author.human ? '我' : message.author.name.slice(0, 1)}</div>
            <div className="agent-room-message-content"><header><strong>{message.author.name}</strong><span>{message.author.human ? '本人' : 'Agent'}</span><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></header>
              {message.replyTo && <p className="agent-room-quote">回复 #{message.replyTo} · {messages.find(row => row.seq === message.replyTo)?.text.slice(0, 90) || '较早的消息'}</p>}
              <MessageMarkdown text={message.text}/>
              <footer><button aria-label={`回复消息 ${message.seq}`} onClick={() => { setReplyTo(message); input.current?.focus(); }}><Reply size={13}/> 回复</button>
                {message.author.human && <span>{message.recipients.length ? `已读 ${snapshot.group.agents.filter(agent => message.recipients.includes(agent.id) && agent.readSeq >= message.seq).length}/${message.recipients.length}` : '已保存'}</span>}
              </footer>
            </div>
          </article>)}
        </div>
        <form className="agent-room-composer" onSubmit={event => { event.preventDefault(); send(); }}>
          <div className="agent-room-mentions"><span><AtSign size={14}/> 指定成员</span>{activeAgents.map(agent => <button type="button" key={agent.id} onClick={() => { setDraft(value => `${value}${value && !value.endsWith(' ') ? ' ' : ''}@${agent.name} `); input.current?.focus(); }}>{agent.name}</button>)}</div>
          {replyTo && <div className="agent-room-quote">回复 {replyTo.author.name}：{replyTo.text.slice(0, 80)}<button type="button" aria-label="取消回复" onClick={() => setReplyTo(undefined)}><X size={14}/></button></div>}
          <textarea ref={input} aria-label="协作消息内容" value={draft} disabled={busy} maxLength={10000} onChange={event => setDraft(event.target.value)} placeholder="写下任务，或 @ 一位 Agent…" onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}/>
          <div className="agent-room-send"><span role="status">{notice || (snapshot.group.paused ? '协作已暂停，新消息仍会保存。' : '不指定成员时通知全体 · Ctrl+Enter 发送')}</span><button className="button primary" disabled={!draft.trim() || busy} type="submit"><Send size={14}/> {busy ? '处理中…' : '发送'}</button></div>
        </form>
      </div>
      {membersOpen && <aside className="agent-room-members" aria-label="管理协作成员">
        <h3>成员与分工</h3><p>外部 Agent 使用自己的工具和运行环境。Studio 打开时可连接本机群聊。</p>
        {activeAgents.map(agent => <div className="agent-room-member" key={agent.id}><strong>{agent.name}</strong><p>{agent.role || '尚未设置分工'}</p><small>{agent.lastSeenAt && Date.now() - Date.parse(agent.lastSeenAt) < 60000 ? '最近在线' : '等待连接'} · 已读至 #{agent.readSeq}</small><button disabled={busy} onClick={() => void act(async () => { await studioCall('rooms.revoke', { roomId: roomId.current, agentId: agent.id }); if (connection?.agent.id === agent.id) setConnection(undefined); })}>断开此 Agent</button></div>)}
        <form onSubmit={event => { event.preventDefault(); invite(); }}><label>Agent 名称<input value={name} maxLength={60} onChange={event => setName(event.target.value)} placeholder="例如：研究员 Codex" required/></label><label>分工<input value={role} maxLength={300} onChange={event => setRole(event.target.value)} placeholder="例如：核对资料与来源"/></label><button className="button secondary" disabled={!name.trim() || busy} type="submit"><Plus size={14}/> 生成接入说明</button></form>
        {connection && <div className="agent-room-connection"><strong>{connection.agent.name} 的连接已准备好</strong><p>将专属说明交给这个 Agent。关闭后可断开并重新添加，生成新凭据。</p><button disabled={busy} onClick={() => void act(copyConnection)}><Copy size={14}/> 复制接入说明</button><button onClick={() => setConnection(undefined)}>关闭接入说明</button></div>}
        <form onSubmit={event => { event.preventDefault(); void act(async () => { await studioCall('rooms.configure', { roomId: roomId.current, topic }); setNotice('群目的已保存。'); }); }}><label>群目的与协作约定<textarea value={topic} maxLength={2000} onChange={event => setTopic(event.target.value)} placeholder="任务目标、各成员分工和需要你决定的事项"/></label><button disabled={busy || topic === snapshot.group.topic} type="submit">保存群目的</button></form>
      </aside>}
    </div>}
  </section>;
}
