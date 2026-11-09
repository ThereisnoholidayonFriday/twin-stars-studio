import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Check, Pencil, X } from 'lucide-react';
import type { ModelConfig, Project } from '../types';
import { studioCall } from '../studioServices';
import { useProjectSessionVisibility } from '../projectActivity';
import { optionSteps, optionsPayload, readQuestionDraft, type QuestionDraft } from '../coordinatorQuestions';
import './CoordinatorQuestions.css';
import { RunImagePreview } from './RunDeliverables';

type Props = { project: Project; models: ModelConfig[]; run?: any; onRun?: (run: any) => void; layout?: 'wizard' | 'form'; disabled?: boolean };
export default function CoordinatorQuestions(props: Props) {
  const [current, setCurrent] = useState<any>();
  useEffect(() => {
    if (props.run || !props.project.skillRunId) return;
    let alive = true, pending = false;
    const refresh = async () => { if (pending) return; pending = true; try { const next = await studioCall('runs.get', { id: props.project.skillRunId }); if (alive) setCurrent(next); } catch { /* The manager displays connection errors. */ } finally { pending = false; } };
    void refresh(); const timer = setInterval(() => void refresh(), 3000);
    const unsubscribe = window.studioDesktop?.services?.onEvent(event => { if (event.id === props.project.skillRunId) void refresh(); });
    return () => { alive = false; clearInterval(timer); unsubscribe?.(); };
  }, [props.project.skillRunId, !!props.run]);
  const run = props.run || current;
  if (!run?.waiting || !['options', 'outline', 'direction'].includes(run.waiting.kind) || run.status !== 'waiting') return null;
  return <QuestionCard key={`${run.id}:${run.waiting.kind}:${run.waiting.version}`} {...props} inline={!props.run} run={run} onRun={value => { setCurrent(value); props.onRun?.(value); }} />;
}
function QuestionCard({ project, models, run, onRun, inline, layout = 'wizard', disabled = false }: Props & { run: any; inline: boolean }) {
  const key = `twin-stars:question:${run.id}:${run.waiting.kind}:${run.waiting.version}`;
  const initialQuery = run.settings?.publicQuery || run.briefDefaults?.public_query || [project.brand, project.platform].filter(Boolean).join(' ');
  const [draft, setDraft] = useState<QuestionDraft>(() => readQuestionDraft(key, initialQuery));
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [collapsed, setCollapsed] = useState(false), [editing, setEditing] = useState(false);
  const submitting = useRef(false);
  const card = useRef<HTMLElement>(null);
  const visible = useProjectSessionVisibility();
  useEffect(() => {
    if (!inline || !visible) return;
    const frame = requestAnimationFrame(() => card.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [inline, visible, draft.step, collapsed]);
  useEffect(() => {
    const sync = (event: Event) => { if ((event as CustomEvent).detail === key) setDraft(readQuestionDraft(key, initialQuery)); };
    window.addEventListener('studio:question-draft', sync);
    return () => window.removeEventListener('studio:question-draft', sync);
  }, [key]);
  const update = (next: QuestionDraft) => {
    setDraft(next);
    try { localStorage.setItem(key, JSON.stringify(next)); window.dispatchEvent(new CustomEvent('studio:question-draft', { detail: key })); } catch { setError('暂时无法保存回答草稿，请保持当前页面打开。'); }
  };
  const kind = run.waiting.kind;
  const step = optionSteps[draft.step];
  const answers = draft.answers;
  const sourceGrade = [...new Set((run.gradeInfo?.document_grades || []).map((g: any) => g.grade))];
  const recommendedGrade = sourceGrade.length === 1 ? sourceGrade[0] : project.grade;
  const imageModel = models.find(model => model.id === run.settings.imageModelId)?.name || '项目图像模型';
  const optionGroups: Record<string, { value: string; title: string; detail: string }[]> = {
    grade: ['S', 'A', 'B', 'C'].map(grade => ({ value: grade, title: `${grade} 级${grade === recommendedGrade ? sourceGrade.length === 1 ? '（资料建议）' : '（当前项目）' : ''}`, detail: `每张逻辑资产最多 ${({S:4,A:3,B:2,C:2} as Record<string,number>)[grade]} 次尝试，样图、失败与返修共用额度。` })),
    route: [{value:'model_api',title:'软件生图（推荐）',detail:`使用本项目的 ${imageModel}，制作前核实规格和参考图支持。`},{value:'lovart',title:'Lovart',detail:'需在设置中完成连接；使用 Nano Banana 2.1 / 2K，制作前核实可用规格和额度。'}],
    sample: [{value:'single',title:'单张代表图（推荐）',detail:'三个方向各制作一张，选定方向后延展整套。'},{value:'integrated_set',title:'整套预览',detail:'三个方向各制作一张整套风格预览；选定后生成独立成品。'}],
    mobile: [{value:'off',title:'暂不增加（推荐）',detail:'按原图需制作；仍检查实际使用尺寸下的可读性。'},{value:'on',title:'增加移动端范围',detail:'将移动端用途、尺寸和预算纳入方案确认。'}],
    source: [{value:'off',title:'只交付成图（推荐）',detail:'保留完整提示词和参考；暂不进行源文件后处理。'},{value:'psd',title:'需要 PSD',detail:'选定方向的全部成品；接受当前图片后另行确认后处理。'},{value:'psb',title:'需要 PSB',detail:'适合大型画布；需要真实图层素材与 Photoshop 验证。'},{value:'psd,psb',title:'PSD 和 PSB 都需要',detail:'源文件处理范围和预算会单独确认。'}],
  };
  const titles: Record<string,string> = { grade:'本项目采用哪个制作等级？',route:'本项目使用哪个生图路径？',sample:'你想怎样比较三个设计方向？',mobile:'需要增加移动端图片吗？',source:'需要可编辑的源文件吗？',query:'用哪些公开关键词研究产品与视觉方向？',review:'这些选择是否符合你的要求？' };
  async function send(action: string, payload: any) {
    if (submitting.current || disabled || run.storage?.state === 'failed' || run.failure?.kind === 'model_unknown') return;
    submitting.current = true; setBusy(true); setError('');
    try { const result = await studioCall(action, { id: run.id, ...payload }); onRun?.(result); }
    catch (cause) { setError((cause as Error).message); }
    finally { submitting.current = false; setBusy(false); }
  }
  const confirm = (payload: any) => send('runs.confirm', { ...run.waiting, ...payload });
  const choose = (value: string) => update({ ...draft, answers: { ...answers, [step]: value }, step: Math.min(draft.step + 1, 6) });
  const samples = (run.assets || []).filter((a: any) => !run.sampleAssetIds?.length || run.sampleAssetIds.includes(a.assetId));
  const selectedSamples = samples.filter((a: any) => a.directionId === answers.direction);
  const selectedReady = run.waiting.samplesSkipped || selectedSamples.length > 0 && selectedSamples.every((a: any) => a.selfChecked && project.assets.some(item => item.id === `skill-${a.attemptId}` && item.url));
  const details = () => window.dispatchEvent(new CustomEvent('studio:coordinator-open', { detail: project.id }));
  if (collapsed) return <button className="coordinator-question-reopen" onClick={() => setCollapsed(false)}>项目总管有待回答的问题 · 继续选择</button>;
  return <section ref={card} className="coordinator-question" aria-label="项目总管提问" aria-busy={busy}>
    <header><div><small>项目总管</small><h3>{kind === 'options' ? layout === 'form' ? '确认项目制作选项' : titles[step] : kind === 'outline' ? '这份三方向大纲和文案可以开始制作吗？' : '你选择哪个方向继续制作？'}</h3></div><nav aria-label="问题导航">{kind === 'options' && layout !== 'form' && <><button aria-label="上一题" disabled={busy || disabled || draft.step === 0} onClick={() => update({...draft,step:draft.step-1})}><ChevronLeft size={16}/></button><span>{draft.step+1} / {optionSteps.length}</span><button aria-label="下一题" disabled={busy || disabled || draft.step === 6 || (step === 'query' ? !draft.publicQuery.trim() : !answers[step])} onClick={() => update({...draft,step:draft.step+1})}><ChevronRight size={16}/></button></>}<button aria-label="收起提问" disabled={busy || disabled} onClick={() => setCollapsed(true)}><X size={15}/></button></nav></header>
    {kind === 'options' && layout === 'form' && <div className="cq-options-form"><h3>一次确认项目选项</h3><p>选择制作等级、制作路径及交付范围，确认后继续研究与方案。</p>{Object.entries(optionGroups).map(([name, options]) => <fieldset key={name}><legend>{titles[name]}</legend><div>{options.map(option => <label key={option.value} className={answers[name] === option.value ? 'selected' : ''}><input type="radio" name={`${key}-${name}`} value={option.value} checked={answers[name] === option.value} disabled={busy || disabled} onChange={() => update({ ...draft, answers: { ...answers, [name]: option.value } })}/><span><strong>{option.title}</strong><small>{option.detail}</small></span></label>)}</div></fieldset>)}<label className="field">公开研究关键词<input aria-label="公开搜索关键词" disabled={busy || disabled} maxLength={500} value={draft.publicQuery} onChange={event => update({ ...draft, publicQuery: event.target.value })}/></label><small>只发送这些关键词进行公开研究。</small><button className="button primary" disabled={busy || disabled} onClick={() => { try { void confirm(optionsPayload(draft)); } catch (cause) { setError((cause as Error).message); } }}>{busy ? '正在提交…' : '确认选项并继续'}</button></div>}
    {kind === 'options' && layout !== 'form' && <>
      {step === 'grade' && run.gradeInfo?.document_grades?.length > 0 && <p className="cq-hint">资料中的等级：{run.gradeInfo.document_grades.map((g:any)=>`${g.grade} · ${g.path} ${g.locator}`).join('；')}。请确认本项目采用的等级。</p>}
      {optionGroups[step]?.map((option,index) => <button key={option.value} className={`cq-option ${answers[step] === option.value ? 'selected' : ''}`} disabled={busy || disabled} onClick={() => choose(option.value)}><span className="cq-number">{answers[step] === option.value ? <Check size={12}/> : index+1}</span><span><strong>{option.title}</strong><small>{option.detail}</small></span><ChevronRight size={15}/></button>)}
      {step === 'query' && <div className="cq-text-answer"><label>公开搜索关键词<input aria-label="公开搜索关键词" value={draft.publicQuery} maxLength={500} disabled={busy || disabled} placeholder="例如：桌面收纳 亚马逊 极简摄影" onChange={event => update({...draft,publicQuery:event.target.value})}/></label><small>只发送这些关键词进行研究，不把项目文件内容放进搜索词。</small><button className="button primary" disabled={busy || disabled || !draft.publicQuery.trim()} onClick={() => update({...draft,step:6})}>查看我的选择</button></div>}
      {step === 'review' && <><dl className="cq-summary">{optionSteps.slice(0,6).map((name,index)=><div key={name}><dt>{['制作等级','生图路径','代表图','移动端','源文件','搜索关键词'][index]}</dt><dd>{name === 'query' ? draft.publicQuery : optionGroups[name]?.find(option=>option.value===answers[name])?.title || '尚未选择'}<button disabled={busy || disabled} onClick={()=>update({...draft,step:index})}>修改</button></dd></div>)}</dl><button className="button primary" disabled={busy || disabled} onClick={()=>{try { void confirm(optionsPayload(draft)); } catch(cause) {setError((cause as Error).message);}}}>{busy ? '正在提交…' : '确认这些选择，自动继续'}</button></>}
    </>}
    {kind === 'outline' && <><div className="cq-directions">{run.outline?.directions?.directions?.map((direction:any)=><article key={direction.direction_id}><strong>{direction.direction_id} · {direction.name || direction.title || direction.core_concept}</strong><p>{direction.core_concept}</p><small>{direction.visual_organization} {direction.photography_or_expression}</small></article>)}</div><details><summary>查看逐图尺寸、文案与预算</summary><ul>{run.outline?.plan?.assets?.map((asset:any)=><li key={asset.asset_id}>{asset.asset_id} · {asset.purpose} · {asset.width} × {asset.height}</li>)}</ul>{run.requirements?.map((item:any)=><p key={item.requirement_id}>{item.requirement_id} · {item.text}</p>)}{run.copies?.map((item:any)=><p key={item.copy_id}>{item.language} · {item.text}</p>)}<p>每逻辑资产最多 {({S:4,A:3,B:2,C:2} as Record<string,number>)[run.settings.grade]} 次，样图与返修共用额度。</p></details><button className="cq-option" disabled={busy || disabled || !!draft.notes.trim()} onClick={()=>void confirm({})}><span className="cq-number">1</span><span><strong>认可大纲、文案和预算</strong><small>按当前方案制作代表图，完成后请你选择方向。</small></span><ChevronRight size={15}/></button><button className="cq-option" disabled={busy || disabled} onClick={()=>setEditing(true)}><span className="cq-number">2</span><span><strong>我想调整方案</strong><small>写下具体改动，总管修订后再请你确认。</small></span><Pencil size={15}/></button></>}
    {kind === 'direction' && <><p className="cq-hint">{run.waiting.samplesSkipped ? '已按明确要求跳过样图，以下选择基于大纲，不代表样图已验证。' : '查看当前真实样图后选择方向，确认后连续制作该方向的整套图片。'}</p>{['D1','D2','D3'].map(direction=>{const assets=samples.filter((a:any)=>a.directionId===direction);const pictures=assets.map((a:any)=>project.assets.find(item=>item.id===`skill-${a.attemptId}`)?.url);const ready=run.waiting.samplesSkipped || assets.length>0 && pictures.every(Boolean) && assets.every((a:any)=>a.selfChecked);return <button key={direction} className={`cq-option cq-direction ${answers.direction===direction?'selected':''}`} disabled={busy || disabled || !ready} onClick={()=>update({...draft,answers:{...answers,direction}})}><span className="cq-number">{direction.slice(1)}</span><span><strong>{direction}{!ready ? ' · 样图读取或检查中' : ''}</strong>{pictures.filter(Boolean).map((url:string,index:number)=><img key={index} src={url} alt={`${direction} 当前样图 ${index+1}`}/>)}</span>{answers.direction===direction && <Check size={16}/>}</button>;})}<button className="button primary" disabled={busy || disabled || !answers.direction || !selectedReady || !!draft.notes.trim()} onClick={()=>void confirm({direction:answers.direction})}>确认 {answers.direction || '方向'} 并制作整套</button></>}
    {kind === 'direction' && !run.waiting.samplesSkipped && <div className="skill-actions">{samples.map((asset: any) => <RunImagePreview key={asset.attemptId} runId={run.id} asset={asset} />)}</div>}
    <footer><button className="cq-note-toggle" disabled={busy || disabled} onClick={()=>setEditing(!editing)}><Pencil size={14}/> {kind==='options' ? '补充我的要求' : '说明需要调整的地方'}</button><button disabled={busy || disabled} onClick={details}>详细进度</button><button disabled={busy || disabled} onClick={()=>setCollapsed(true)}>稍后回答</button></footer>
    {(editing || draft.notes) && <div className="cq-text-answer"><textarea aria-label="补充要求" disabled={busy || disabled} maxLength={6000} placeholder="写下希望总管注意或调整的具体要求…" value={draft.notes} onChange={event=>update({...draft,notes:event.target.value})}/>{kind==='options' ? <small>随最后的选择一并提交；不会自动代替你的选项。</small> : <button className="button secondary" disabled={busy || disabled || !draft.notes.trim()} onClick={()=>void send('runs.control',{action:'revise',value:{request:draft.notes.trim(),waitingVersion:run.waiting.version,assetIds:kind==='direction'?(run.assets||[]).filter((a:any)=>!answers.direction || a.directionId===answers.direction).map((a:any)=>a.assetId):[]}})}>提交修改，重新确认方案</button>}</div>}
    {error && <p className="cq-error" role="alert">{error}</p>}
  </section>;
}
