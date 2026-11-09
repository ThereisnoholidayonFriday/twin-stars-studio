import { useEffect, useRef, useState } from 'react';
import type { HermesConnection, Project } from '../types';
import { studioCall } from '../studioServices';
import './ToolConnections.css';
type Bridge = { enabled: boolean; url: string; runIds: string[]; allowResume: boolean; token?: string; config?: string };
export default function RemoteTaskSettings({ projects, config }: { projects: Project[]; config: HermesConnection }) {
  const [bridge, setBridge] = useState<Bridge>(), [selected, setSelected] = useState<string[]>([]), [resume, setResume] = useState(false);
  const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState('');
  const lock = useRef(false);
  useEffect(() => { let active = true; void studioCall<Bridge>('remote.status').then(value => { if (active) setBridge(value); }).catch(error => { if (active) setFeedback(error.message); }); return () => { active = false; }; }, []);
  async function perform(action: () => Promise<void>) { if (lock.current) return; lock.current = true; setBusy(true); try { await action(); } catch (error) { setFeedback((error as Error).message); } finally { lock.current = false; setBusy(false); } }
  const runs = projects.filter(project => project.skillRunId);
  return <section className="tool-connection remote-task-settings" aria-label="微信本机任务授权">
    <h3>微信操控本机任务</h3>
    <p>通过同一台电脑的 Hermes MCP 接入，只允许查询和暂停选定任务。微信用户白名单由 Hermes 执行，请先应用下方通道配置。桥接只监听本机，关闭软件后失效。</p>
    {bridge?.enabled ? <><p>桥接已开启 · {bridge.runIds.length} 个任务 · {bridge.allowResume ? '允许恢复' : '不允许恢复'}</p><code>{bridge.url}</code><p>退出此设置页后桥接继续运行，可随时在这里关闭。</p><button disabled={busy} onClick={() => void perform(async () => { setBridge(await studioCall('remote.stop')); setFeedback('桥接已关闭，原令牌失效'); })}>关闭桥接并撤销授权</button></> : <>
      {runs.length ? <fieldset disabled={busy}><legend>授权项目</legend>{runs.map(project => <label className="tool-check" key={project.id}><input type="checkbox" checked={selected.includes(project.skillRunId!)} onChange={e => setSelected(current => e.target.checked ? [...current, project.skillRunId!] : current.filter(id => id !== project.skillRunId))} />{project.name}</label>)}</fieldset> : <p>暂无可授权任务，请先在项目中启动总管。</p>}
      <label className="tool-check"><input type="checkbox" disabled={busy} checked={resume} onChange={e => setResume(e.target.checked)} />允许恢复已暂停的任务（可能继续消耗已配置模型的额度）</label>
      <button disabled={busy || !selected.length || config.dmPolicy !== 'allowlist' || !config.allowedUsers.trim()} onClick={() => void perform(async () => { setBridge(await studioCall('remote.start', { runIds: selected.filter(id => runs.some(p => p.skillRunId === id)), dmPolicy: config.dmPolicy, allowedUsers: config.allowedUsers, allowResume: resume })); setFeedback('请将配置合并到 Hermes，并设置本次会话令牌。'); })}>开启所选任务桥接</button>
      {(config.dmPolicy !== 'allowlist' || !config.allowedUsers.trim()) && <p>先在下方把私聊策略设为白名单，并填写授权用户。</p>}
    </>}
    {bridge?.enabled && bridge.config && <><p>将此片段合并到 Hermes config.yaml；保留原有配置。将令牌写入该 Hermes profile 的 .env，再重启 Hermes。</p><pre>{bridge.config}</pre><button disabled={busy} onClick={() => void perform(async () => { await navigator.clipboard.writeText(bridge.config!); setFeedback('配置片段已复制'); })}>复制配置片段</button><button disabled={busy} onClick={() => void perform(async () => { await navigator.clipboard.writeText(`TWIN_STARS_TASK_TOKEN=${bridge.token}`); setFeedback('会话令牌已复制，请妥善保存到 Hermes .env'); })}>复制令牌环境变量</button></>}
    {bridge?.enabled && !bridge.token && <p>令牌仅在开启时提供。需要重新配置 Hermes 时，请先关闭再开启桥接。</p>}
    <p role="status">{feedback}</p>
  </section>;
}
