import { useEffect, useRef, useState } from 'react';
import type { Project, ModelConfig } from '../types';
import { studioCall } from '../studioServices';
import { coordinatorAssignments } from '../projectCoordinator';
import { emptyRule, ruleLabels, ruleStateLabels, type LearningRule, type LearningRecord } from '../agentLearning';
import './AgentLearningPanel.css';

function RuleEditor({ value, onChange }: { value: LearningRule; onChange: (rule: LearningRule) => void }) {
  const change = (patch: Partial<LearningRule>) => onChange({ ...value, ...patch });
  return <div className="learning-rule-fields">
    <label>规则标题<input value={value.title} maxLength={160} onChange={e => change({ title: e.target.value })} /></label>
    <label>检查方式<select value={value.type} onChange={e => change({ type: e.target.value })}>{Object.entries(ruleLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label className="learning-wide">具体要求<textarea value={value.instruction} maxLength={1200} onChange={e => change({ instruction: e.target.value })} /></label>
    {value.type === 'exact_size' && <><label>宽度（像素）<input type="number" min={1} max={32768} value={value.width || ''} onChange={e => change({ width: Number(e.target.value) })} /></label><label>高度（像素）<input type="number" min={1} max={32768} value={value.height || ''} onChange={e => change({ height: Number(e.target.value) })} /></label></>}
    {['prompt_contains', 'prompt_forbidden', 'evidence_required'].includes(value.type) && <label className="learning-wide">检查原文<input value={value.value || ''} maxLength={500} onChange={e => change({ value: e.target.value })} /></label>}
    <label>适用操作<select value={value.operation} onChange={e => change({ operation: e.target.value })}><option value="all">生成与改图</option><option value="generate">首次生成</option><option value="edit">局部改图</option></select></label>
    <label>资产 ID（留空表示全部）<input value={value.assetIds.join(', ')} onChange={e => change({ assetIds: e.target.value.split(/[,，\s]+/).filter(Boolean) })} /></label>
  </div>;
}
function Candidate({ record, project, busy, act }: { record: LearningRecord; project: Project; busy: boolean; act: (action: string, input: object) => Promise<boolean> }) {
  const [rule, setRule] = useState(record.rule), [scope, setScope] = useState('project');
  return <article className="learning-card">
    <strong>{record.rule.title}</strong><small>待确认 · {record.source.kind === 'skill_snapshot' ? '来自 Twin Stars Max' : '来自用户反馈'}</small>
    <details><summary>原始依据</summary><p>{record.feedback}</p>{record.source.document && <p>{record.source.document} · {record.source.section}<br/>来源指纹：{record.source.sha256}</p>}</details>
    <RuleEditor value={rule} onChange={setRule} />
    <label>生效范围<select value={scope} onChange={e => setScope(e.target.value)}><option value="project">仅当前项目</option><option value="brand" disabled={!project.brandProfileId}>同品牌项目</option><option value="personal">我的所有启用项目</option></select></label>
    <div className="learning-actions"><button className="button primary" disabled={busy || !record.sourceValid} onClick={() => void act('learning.approve', { recordId: record.id, rule, scope })}>确认生效</button><button className="button secondary" disabled={busy} onClick={() => void act('learning.withdraw', { recordId: record.id, reason: '用户未采用此候选' })}>不采用</button></div>
    {!record.sourceValid && <p role="alert">来源已变化，请重新整理反馈。</p>}
  </article>;
}
export default function AgentLearningPanel({ project, models }: { project: Project; models: ModelConfig[] }) {
  const [data, setData] = useState<{ enabled: boolean; records: LearningRecord[] }>({ enabled: false, records: [] });
  const [history, setHistory] = useState<any[]>([]), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('rules'), [feedback, setFeedback] = useState(''), [rule, setRule] = useState<LearningRule>(emptyRule), [query, setQuery] = useState(''), [results, setResults] = useState<any>();
  const organizeRequest = useRef<{ feedback: string; id: string } | null>(null);
  const candidates = data.records.filter(row => row.state === 'candidate');
  const analysis = coordinatorAssignments(project, models).find(row => row.key === 'analysisModelId');
  const model = analysis?.candidates.find(row => row.id === project.coordinator?.analysisModelId) || (!project.coordinator?.analysisModelId ? analysis?.candidates[0] : undefined);
  const load = async () => {
    const [next, events] = await Promise.all([studioCall('learning.list', { project }), studioCall('learning.history', { project })]); setData(next); setHistory(events);
  };
  useEffect(() => {
    let alive = true;
    if (window.studioDesktop?.services) void Promise.all([studioCall('learning.list', { project }), studioCall('learning.history', { project })]).then(([next, events]) => { if (alive) { setData(next); setHistory(events); } }).catch(cause => { if (alive) setError(cause.message); });
    return () => { alive = false; };
  }, [project]);
  async function act(action: string, input: object = {}) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await studioCall(action, { project, ...input });
      if (action === 'learning.backup') setNotice('规则库已备份：' + result.path);
      if (action === 'learning.restore' && !result.cancelled) setNotice('规则库已恢复；当前任务需要核对规则快照。原库备份：' + result.previousBackup);
      if (action === 'learning.preset') { setNotice(`已载入 ${result.added.length} 条 Max 规则候选；确认后用于后续任务。`); setTab('candidates'); }
      await load();
      return true;
    } catch (cause) { setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function organize() {
    if (organizeRequest.current?.feedback !== feedback) organizeRequest.current = { feedback, id: crypto.randomUUID() };
    if (await act('learning.organize', { feedback, model, requestId: organizeRequest.current.id })) setTab('candidates');
  }
  async function approveMax() {
    setBusy(true); setError('');
    try {
      for (const candidate of candidates.filter(row => row.source.kind === 'skill_snapshot' && row.sourceValid)) await studioCall('learning.approve', { project, recordId: candidate.id, scope: 'project' });
      await load(); setNotice('Max 候选已确认为当前项目规则。');
    } catch (cause) { setError((cause as Error).message); await load().catch(() => {}); }
    finally { setBusy(false); }
  }
  if (!window.studioDesktop?.services) return <p className="coordinator-note">规则与学习需要 Windows 桌面版。</p>;
  return <section className="agent-learning" aria-label="规则与学习">
    <div className="learning-heading"><div><h3>规则与学习</h3><p>采用 Twin Stars Max 的制作要求，结合你确认的经验约束总管执行。</p></div><label className="learning-toggle"><input type="checkbox" checked={data.enabled} disabled={busy} onChange={e => void act('learning.configure', { enabled: e.target.checked })} />本项目启用</label></div>
    <p className="learning-note">修改用于新任务；已有任务先暂停，再“重新读取更新资料与配置”。撤回规则会阻止使用旧快照继续执行。实际成图检查仍需看图，提示类规则不能当作验收通过。</p>
    <div className="learning-actions"><button className="button secondary" disabled={busy} onClick={() => void act('learning.preset')}>载入 Max 规则候选</button><button className="button secondary" disabled={busy} onClick={() => void act('learning.backup')}>备份规则库</button><button className="button secondary" disabled={busy} onClick={() => void act('learning.restore')}>恢复备份</button><button className="button secondary" disabled={busy} onClick={() => void act('learning.list')}>刷新记录</button></div>
    {error && <p role="alert" className="coordinator-error">{error}</p>}{notice && <p role="status">{notice}</p>}
    <nav className="learning-tabs" aria-label="规则与学习分区">{[['rules', '执行规则'], ['candidates', `待确认经验 (${candidates.length})`], ['feedback', '整理反馈'], ['history', '检查记录']].map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}</nav>
    {tab === 'rules' && <>
      <div className="learning-search"><input aria-label="搜索有效经验" placeholder="搜索有效经验" value={query} onChange={e => setQuery(e.target.value)} /><button className="button secondary" disabled={busy || !query.trim()} onClick={() => { setBusy(true); setError(''); void studioCall('learning.search', { project, query, semantic: true }).then(setResults).catch(cause => setError(cause.message)).finally(() => setBusy(false)); }}>本地检索</button></div>
      {results && <p role="status">{results.warning || (results.mode === 'hybrid' ? '本地语义与关键词结果' : '关键词结果')}：{results.matches.map((item: any) => item.record.rule.title).join('、') || '无匹配经验'}</p>}
      {data.records.filter(row => row.state !== 'candidate').map(row => <article className="learning-card" key={row.id}><div className="learning-row"><strong>{row.rule.title}</strong><span>{ruleStateLabels[row.state]} · {row.scope === 'project' ? '当前项目' : row.scope === 'brand' ? '同品牌' : '个人通用'}</span></div><p>{row.rule.instruction}</p><small>{ruleLabels[row.rule.type]}{row.source.enforcement === 'existing_control' && ' · 执行限制沿用当前 V6 控制器'} · {row.rule.assetIds.length ? row.rule.assetIds.join('、') : '全部资产'}</small><details><summary>来源与版本</summary><p>{row.source.document ? `${row.source.document} · ${row.source.section}` : '用户明确反馈'}</p><blockquote>{row.feedback}</blockquote>{row.source.sha256 && <code>{row.source.sha256}</code>}</details>{!row.sourceValid && <p role="alert">原消息已变化，此规则不能继续使用。</p>}{row.state === 'active' && <button className="button secondary" disabled={busy} onClick={() => void act('learning.withdraw', { recordId: row.id, reason: '用户在规则面板撤回' })}>撤回规则</button>}</article>)}
      {!data.records.some(row => row.state !== 'candidate') && <p className="learning-empty">先载入 Max 规则或整理一条反馈，确认后会显示在这里。</p>}
    </>}
    {tab === 'candidates' && <>{candidates.some(row => row.source.kind === 'skill_snapshot' && row.sourceValid) && <button className="button primary" disabled={busy} onClick={() => void approveMax()}>采用全部 Max 候选（当前项目）</button>}{candidates.map(record => <Candidate key={record.id} record={record} project={project} busy={busy} act={act} />)}{!candidates.length && <p className="learning-empty">暂无待确认经验。</p>}</>}
    {tab === 'feedback' && <div className="learning-card"><label>你的原始反馈<textarea aria-label="你的原始反馈" value={feedback} maxLength={12000} onChange={e => setFeedback(e.target.value)} placeholder="例如：这次只改伞布颜色，底座不能变。" /></label><button className="button secondary" disabled={busy || !feedback.trim() || !model} onClick={() => void organize()}>用策划模型整理候选</button><p className="learning-note">此按钮调用 {model?.name || '项目策划模型（尚未配置）'}，可能产生 API 费用。只生成候选，确认后才生效；也可直接填写下方规则，无需模型调用。</p><RuleEditor value={rule} onChange={setRule} /><button className="button primary" disabled={busy || !feedback.trim() || !rule.title.trim() || !rule.instruction.trim()} onClick={() => void act('learning.propose', { feedback, rules: [rule] }).then(success => { if (success) setTab('candidates'); })}>保存手工候选</button></div>}
    {tab === 'history' && <>{history.map(row => <article className="learning-card" key={row.seq}><div className="learning-row"><strong>{({ check: '执行检查', snapshot: '任务规则快照', approved: '经验已确认', candidate: '候选已保存', revoked: '规则已撤回', rejected: '候选未采用', configuration: '启用设置', skipped_by_user: '用户明确跳过审核' } as Record<string, string>)[row.kind] || row.kind}</strong><time>{new Date(row.created_at).toLocaleString()}</time></div>{row.body.assetId && <p>资产：{row.body.assetId}</p>}{row.body.checks?.map((item: any) => <p key={item.ruleId} data-status={item.status}>{item.status === 'block' ? '需要处理' : item.status === 'pass' ? '通过' : item.status === 'advice' ? '提示' : '本阶段不适用'} · {item.title}：{item.message}</p>)}{row.body.reason && <p>{row.body.reason}</p>}{row.body.ruleIds && <small>{row.body.ruleIds.length} 条规则 · {row.body.hash?.slice(0, 12)}</small>}</article>)}{!history.length && <p className="learning-empty">任务使用规则后，这里会记录版本和检查结果。</p>}</>}
  </section>;
}
