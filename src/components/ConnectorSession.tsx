import { useEffect, useRef, useState } from 'react';
import type { Connector } from '../types';
import { studioCall } from '../studioServices';
import './ToolConnections.css';
type Tool = { name: string; description?: string; inputSchema?: unknown };
export default function ConnectorSession({ connector }: { connector: Connector }) {
  const [token, setToken] = useState(''), [tools, setTools] = useState<Tool[]>([]), [connected, setConnected] = useState(false);
  const [tool, setTool] = useState(''), [args, setArgs] = useState('{}'), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState('未连接');
  const sequence = useRef(0), lock = useRef(false);
  const signature = JSON.stringify(connector);
  useEffect(() => {
    sequence.current++; lock.current = false; setBusy(false); setConnected(false); setTools([]); setToken(''); setConfirmed(false); setFeedback('未连接');
    return () => { sequence.current++; void studioCall('connectors.disconnect', { id: connector.id }).catch(() => {}); };
  }, [signature, connector.id]);
  async function perform(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const seq = sequence.current;
    try { await action(); } catch (error) { if (seq === sequence.current) setFeedback(String((error as Error).message).split(token || '\0').join('[令牌]')); }
    finally { if (seq === sequence.current) { lock.current = false; setBusy(false); } }
  }
  async function connect() {
    const seq = sequence.current;
    const result = await studioCall<{ tools: Tool[]; note?: string }>('connectors.connect', { connector, token });
    if (seq !== sequence.current) return;
    setTools(result.tools); setTool(result.tools[0]?.name || ''); setConfirmed(false); setConnected(true); setToken('');
    setFeedback(result.note || `已连接，发现 ${result.tools.length} 个工具`);
  }
  async function execute() {
    const argumentsValue: unknown = JSON.parse(args), seq = sequence.current;
    const result = await studioCall('connectors.execute', { connector, tool, arguments: argumentsValue, confirmed });
    if (seq !== sequence.current) return;
    setConfirmed(false); setFeedback(JSON.stringify(result, null, 2).slice(0, 32000));
  }
  async function disconnect() {
    const wasBusy = busy, seq = ++sequence.current;
    lock.current = true; setBusy(true); setConnected(false); setTools([]); setConfirmed(false);
    setFeedback('正在停止等待并断开连接…');
    try {
      await studioCall('connectors.disconnect', { id: connector.id });
      if (seq === sequence.current) setFeedback(wasBusy ? '已停止等待并断开。远端任务可能仍在运行，请核对服务端结果后再决定是否重试。' : '已断开');
    } catch { if (seq === sequence.current) setFeedback('断开未完成，请核对服务端状态；不会自动重试工具调用。'); }
    finally { if (seq === sequence.current) { lock.current = false; setBusy(false); } }
  }
  return <div className="tool-connection" aria-label={`${connector.name} 连接会话`}>
    {!connected && <><label>访问令牌（可选，仅保存在本次会话）<input type="password" autoComplete="off" value={token} disabled={busy} onChange={e => setToken(e.target.value)} /></label><p>连接 stdio 会启动配置中的本机程序，请先核对命令及来源。</p><button disabled={busy || !connector.endpoint.trim()} onClick={() => void perform(connect)}>{busy ? '连接中…' : '连接并发现工具'}</button></>}
    {connected && <><label>工具<select value={tool} disabled={busy} onChange={e => { setTool(e.target.value); setConfirmed(false); }}>{tools.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
      <p>{tools.find(item => item.name === tool)?.description}</p>
      {tools.find(item => item.name === tool)?.inputSchema != null && <details><summary>参数格式</summary><pre>{JSON.stringify(tools.find(item => item.name === tool)?.inputSchema, null, 2)}</pre></details>}
      <label>参数（JSON 对象）<textarea rows={5} value={args} disabled={busy} onChange={e => { setArgs(e.target.value); setConfirmed(false); }} /></label>
      <label className="tool-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />我已核对工具和参数，同意执行这次调用（可能修改外部数据或产生费用）</label>
      <div className="tool-actions"><button disabled={busy || !confirmed || !tool} onClick={() => void perform(execute)}>{busy ? '执行中…' : '执行工具'}</button></div></>}
    {(connected || busy) && <button onClick={() => void disconnect()}>{busy ? '停止等待并断开' : '断开连接'}</button>}
    <pre role="status" aria-live="polite">{feedback}</pre>
  </div>;
}
